import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Circle,
  Hexagon,
  LocateFixed,
  LogIn,
  MapPinPlus,
  Navigation,
  Radar,
  ShieldCheck,
  Square,
  Target,
  Timer,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { TacticalMap, type MapFocusTarget } from '../components/TacticalMap.tsx';
import type { GpsPermissionState, GpsReading } from '../lib/useDeviceTelemetry.ts';
import {
  DEFAULT_BOUNDARY,
  extractRoomCode,
  formatIntervalSeconds,
  formatTimeLimitLabel,
  type GameBoundary,
  type GameSettings,
} from '../shared/types.ts';

interface CreateGameScreenProps {
  defaultName: string;
  defaultSettings: GameSettings;
  gpsReading: GpsReading | null;
  gpsStatus: GpsPermissionState;
  gpsError: string | null;
  isLocating: boolean;
  livePreview: boolean;
  onToggleLivePreview: (enabled: boolean) => void;
  onSetManualLocation: (lat: number, lng: number, accuracy?: number) => GpsReading;
  lastError: string | null;
  onRequestGps: () => Promise<GpsReading | null>;
  onCreate: (name: string, boundary: GameBoundary, settings: GameSettings) => void;
  onBack: () => void;
}

export const CreateGameScreen: React.FC<CreateGameScreenProps> = ({
  defaultName,
  defaultSettings,
  gpsReading,
  gpsStatus,
  gpsError,
  isLocating,
  livePreview,
  onToggleLivePreview,
  onSetManualLocation,
  lastError,
  onRequestGps,
  onCreate,
  onBack,
}) => {
  const [name, setName] = useState(defaultName);
  const [boundary, setBoundary] = useState<GameBoundary>(() => ({
    ...DEFAULT_BOUNDARY,
    center: gpsReading
      ? { lat: gpsReading.lat, lng: gpsReading.lng }
      : DEFAULT_BOUNDARY.center,
  }));
  const [settings, setSettings] = useState<GameSettings>(defaultSettings);
  const [localError, setLocalError] = useState<string | null>(null);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [coordInput, setCoordInput] = useState('');
  const [timingDraft, setTimingDraft] = useState(() => {
    const secondsToMinutesInput = (seconds: number) =>
      Number.isFinite(seconds) && seconds > 0
        ? String(Math.round((seconds / 60) * 10) / 10)
        : '';
    return {
      impostorPingMinutes: secondsToMinutesInput(defaultSettings.impostorPingIntervalSeconds) || '2',
      normalPingMinutes: secondsToMinutesInput(defaultSettings.normalPingIntervalSeconds) || '6',
      timeLimitMinutes: secondsToMinutesInput(defaultSettings.timeLimitSeconds),
    };
  });
  const autoGpsRequestedRef = useRef(false);
  const autoCenteredRef = useRef(false);
  const userAdjustedBoundaryRef = useRef(false);

  const formatMinutesInput = (seconds: number) =>
    seconds > 0 ? String(Math.round((seconds / 60) * 10) / 10) : '';

  const syncTimingSetting = (
    key: 'impostorPingMinutes' | 'normalPingMinutes' | 'timeLimitMinutes',
    raw: string
  ) => {
    setTimingDraft((prev) => ({ ...prev, [key]: raw }));
    const cleaned = raw.replace(',', '.').trim();
    const num = cleaned === '' ? NaN : Number(cleaned);

    if (key === 'timeLimitMinutes') {
      if (cleaned === '' || !Number.isFinite(num) || num <= 0) {
        setSettings((s) => ({ ...s, timeLimitSeconds: 0 }));
        return;
      }
      const minutes = Math.min(240, Math.max(1, num));
      setSettings((s) => ({
        ...s,
        timeLimitSeconds: Math.round(minutes * 60),
      }));
      return;
    }

    const isImpostor = key === 'impostorPingMinutes';
    const fallback = isImpostor ? 2 : 6;
    const min = isImpostor ? 1 : 2;
    const max = isImpostor ? 10 : 20;
    const minutes = Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
    setSettings((s) => ({
      ...s,
      ...(isImpostor
        ? { impostorPingIntervalSeconds: Math.round(minutes * 60) }
        : { normalPingIntervalSeconds: Math.round(minutes * 60) }),
    }));
  };

  const normalizeTimingOnBlur = (
    key: 'impostorPingMinutes' | 'normalPingMinutes' | 'timeLimitMinutes'
  ) => {
    setTimingDraft((prev) => {
      const cleaned = prev[key].replace(',', '.').trim();
      const num = cleaned === '' ? NaN : Number(cleaned);
      if (key === 'timeLimitMinutes') {
        const seconds =
          cleaned === '' || !Number.isFinite(num) || num <= 0
            ? 0
            : Math.round(Math.min(240, Math.max(1, num)) * 60);
        return { ...prev, [key]: formatMinutesInput(seconds) };
      }
      const isImpostor = key === 'impostorPingMinutes';
      const fallback = isImpostor ? 2 : 6;
      const min = isImpostor ? 1 : 2;
      const max = isImpostor ? 10 : 20;
      const minutes = Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
      return { ...prev, [key]: formatMinutesInput(Math.round(minutes * 60)) };
    });
  };

  const setTimeLimitPreset = (minutes: number | null) => {
    const next = minutes === null ? '' : String(minutes);
    setTimingDraft((prev) => ({ ...prev, timeLimitMinutes: next }));
    setSettings((s) => ({
      ...s,
      timeLimitSeconds: minutes === null ? 0 : minutes * 60,
    }));
  };

  const focusOn = (lat: number, lng: number, zoom = 18) => {
    setFocusTarget({ lat, lng, zoom, key: Date.now() });
  };

  // Ask for a live GPS fix automatically when the host opens this screen so the
  // map starts at their real location instead of the placeholder default.
  useEffect(() => {
    if (autoGpsRequestedRef.current) return;
    if (gpsReading || gpsStatus === 'denied' || gpsStatus === 'unavailable' || isLocating) return;
    autoGpsRequestedRef.current = true;
    void onRequestGps();
  }, [gpsReading, gpsStatus, isLocating, onRequestGps]);

  // Center the boundary + map on the first live fix unless the host already
  // placed the boundary manually.
  useEffect(() => {
    if (!gpsReading || gpsReading.source === 'manual') return;
    if (autoCenteredRef.current || userAdjustedBoundaryRef.current) return;
    autoCenteredRef.current = true;
    setBoundary((prev) =>
      prev.shape === 'CIRCLE'
        ? { ...prev, center: { lat: gpsReading.lat, lng: gpsReading.lng } }
        : prev
    );
    setFocusTarget({ lat: gpsReading.lat, lng: gpsReading.lng, zoom: 17, key: Date.now() });
    setLocationNotice(
      `Map centered on your live location (${gpsReading.lat.toFixed(5)}, ${gpsReading.lng.toFixed(
        5
      )})`
    );
  }, [gpsReading]);

  // One-tap: grab device live GPS location and center the boundary map on it
  const handleAddLiveLocation = async () => {
    setLocalError(null);
    setLocationNotice(null);
    const fix = await onRequestGps();
    if (!fix) return;

    autoCenteredRef.current = true;
    if (boundary.shape === 'POLYGON') {
      setBoundary((prev) => ({
        ...prev,
        center: { lat: fix.lat, lng: fix.lng },
        polygon: [...prev.polygon, { lat: fix.lat, lng: fix.lng }],
      }));
      setLocationNotice(
        `Added live GPS point #${boundary.polygon.length + 1} (${fix.lat.toFixed(5)}, ${fix.lng.toFixed(5)})`
      );
    } else {
      setBoundary((prev) => ({
        ...prev,
        center: { lat: fix.lat, lng: fix.lng },
      }));
      setLocationNotice(
        `Boundary centered on your live location (±${Math.round(fix.accuracy)}m)`
      );
    }
    focusOn(fix.lat, fix.lng, 18);
  };

  const handleToggleLiveTracking = async () => {
    setLocalError(null);
    if (!livePreview) {
      onToggleLivePreview(true);
      const fix = await onRequestGps();
      if (fix) {
        autoCenteredRef.current = true;
        setBoundary((prev) =>
          prev.shape === 'CIRCLE' ? { ...prev, center: { lat: fix.lat, lng: fix.lng } } : prev
        );
        focusOn(fix.lat, fix.lng, 18);
        setLocationNotice('Live GPS tracking enabled for boundary setup.');
      }
    } else {
      onToggleLivePreview(false);
      setLocationNotice(null);
    }
  };

  const handleApplyManualCoords = () => {
    setLocalError(null);
    setLocationNotice(null);
    const parts = coordInput
      .trim()
      .split(/[,\s]+/)
      .filter(Boolean);
    if (parts.length < 2) {
      setLocalError('Enter latitude and longitude separated by a comma, e.g. 23.8103, 90.4125');
      return;
    }
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setLocalError('Coordinates out of valid range (lat -90 to 90, lng -180 to 180).');
      return;
    }

    userAdjustedBoundaryRef.current = true;
    onSetManualLocation(lat, lng, 10);
    if (boundary.shape === 'POLYGON') {
      setBoundary((prev) => ({
        ...prev,
        center: { lat, lng },
        polygon: [...prev.polygon, { lat, lng }],
      }));
      setLocationNotice(`Added pinned point (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
    } else {
      setBoundary((prev) => ({
        ...prev,
        center: { lat, lng },
      }));
      setLocationNotice(`Boundary centered at (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
    }
    focusOn(lat, lng, 18);
    setCoordInput('');
    setShowManualEntry(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!name.trim()) {
      setLocalError('Enter your host player name.');
      return;
    }
    if (boundary.shape === 'POLYGON' && boundary.polygon.length < 3) {
      setLocalError('Tap at least 3 points on the map or use Add Live Location to form a polygon.');
      return;
    }
    if (!settings.groundLevelSafetyConfirmed) {
      setLocalError('Confirm the ground-level safety declaration to create the room.');
      return;
    }
    onToggleLivePreview(false);
    onCreate(name.trim(), boundary, settings);
  };

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11]">
      <header className="safe-top sticky top-0 z-30 border-b border-white/[0.07] bg-[#0B0E11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-8">
          <button
            type="button"
            onClick={() => {
              onToggleLivePreview(false);
              onBack();
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-sm text-[#9BA7B4] transition hover:text-white sm:gap-2 sm:px-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 min-[360px]:flex">
              <Target className="h-4 w-4 text-[#10B981]" />
            </span>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate font-display text-base font-bold tracking-wide text-white sm:text-xl">
                Host a Match
              </h1>
              <p className="hidden text-[10px] font-medium tracking-[0.14em] text-[#6E7B8A] sm:block">
                DEFINE FIELD · SET RULES · OPEN LOBBY
              </p>
            </div>
          </div>
          <span className="hidden shrink-0 rounded-full border border-white/10 bg-[#141920] px-2.5 py-1 text-[10px] font-medium text-[#9BA7B4] sm:inline-flex">
            Step 1 of 2
          </span>
        </div>
      </header>

      <form
        onSubmit={handleSubmit}
        className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-5 px-4 py-5 sm:gap-6 sm:px-8 sm:py-6 lg:grid-cols-12"
      >
        {/* Map Column */}
        <section className="flex flex-col gap-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-[#10B981]/12 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#10B981]">
                  01
                </span>
                <h2 className="text-sm font-semibold text-white">Permitted playing area</h2>
              </div>
              <p className="mt-1 text-xs text-[#9BA7B4]">
                {boundary.shape === 'CIRCLE'
                  ? 'Tap the map or add your live location to center the boundary.'
                  : 'Walk around and tap Add Live Location (or tap map) to place corners.'}
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-[#141920] p-1">
              <button
                type="button"
                onClick={() => setBoundary((b) => ({ ...b, shape: 'CIRCLE' }))}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition sm:min-h-[34px] ${
                  boundary.shape === 'CIRCLE'
                    ? 'bg-[#10B981] text-[#0B0E11]'
                    : 'text-[#9BA7B4] hover:text-white'
                }`}
              >
                <Circle className="h-3 w-3" />
                Circle
              </button>
              <button
                type="button"
                onClick={() => setBoundary((b) => ({ ...b, shape: 'POLYGON' }))}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition sm:min-h-[34px] ${
                  boundary.shape === 'POLYGON'
                    ? 'bg-[#10B981] text-[#0B0E11]'
                    : 'text-[#9BA7B4] hover:text-white'
                }`}
              >
                <Hexagon className="h-3 w-3" />
                Polygon
              </button>
            </div>
          </div>

          <TacticalMap
            boundary={boundary}
            ownLocation={gpsReading}
            editable
            onChangeBoundary={(next) => {
              userAdjustedBoundaryRef.current = true;
              setBoundary(next);
            }}
            focusTarget={focusTarget}
            onRequestGps={handleAddLiveLocation}
            className="h-[300px] min-[380px]:h-[340px] sm:h-[420px] lg:h-[500px] lg:min-h-[440px]"
          />

          {/* Add Live Location Controls */}
          <div className="space-y-3 rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddLiveLocation}
                disabled={isLocating}
                className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#38BDF8] px-3 text-xs font-semibold text-[#0B0E11] transition hover:bg-[#56C9FA] active:scale-[0.98] disabled:opacity-60 whitespace-nowrap sm:px-4"
              >
                <MapPinPlus className="h-4 w-4 shrink-0" />
                {isLocating
                  ? 'Getting Live GPS...'
                  : boundary.shape === 'POLYGON'
                  ? 'Add Live Location Point'
                  : 'Add My Live Location'}
              </button>

              <button
                type="button"
                onClick={handleToggleLiveTracking}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition whitespace-nowrap ${
                  livePreview
                    ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981]'
                    : 'border-white/12 bg-[#0B0E11] text-[#E6EDF3] hover:bg-white/5'
                }`}
              >
                <Navigation className="h-3.5 w-3.5" />
                {livePreview ? 'Live GPS On' : 'Track Live'}
              </button>

              <button
                type="button"
                onClick={() => setShowManualEntry((v) => !v)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-[#0B0E11] px-3 text-xs font-medium text-[#CBD5E1] transition hover:bg-white/5 whitespace-nowrap"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Coordinates
              </button>
            </div>

            {showManualEntry && (
              <div className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E11] p-3 sm:flex-row">
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={coordInput}
                  onChange={(e) => setCoordInput(e.target.value)}
                  placeholder="Paste lat, lng (e.g. 23.8103, 90.4125)"
                  className="min-h-[44px] flex-1 rounded-lg border border-white/12 bg-[#141920] px-3 font-mono-tabular text-base text-white placeholder-[#5C6875] focus:border-[#38BDF8] focus:outline-none sm:text-xs"
                />
                <button
                  type="button"
                  onClick={handleApplyManualCoords}
                  className="min-h-[44px] rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-[#0B0E11] hover:bg-[#16CC90] whitespace-nowrap"
                >
                  Add Location
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
              {boundary.shape === 'CIRCLE' ? (
                <div className="flex min-w-[200px] flex-1 flex-col gap-2">
                  <div className="flex items-center gap-3">
                    <label
                      htmlFor="radius-slider"
                      className="text-xs font-medium text-[#9BA7B4] whitespace-nowrap"
                    >
                      Radius
                    </label>
                    <input
                      id="radius-slider"
                      type="range"
                      min={40}
                      max={600}
                      step={10}
                      value={boundary.radiusMeters}
                      onChange={(e) => {
                        userAdjustedBoundaryRef.current = true;
                        setBoundary((b) => ({ ...b, radiusMeters: Number(e.target.value) }));
                      }}
                      className="h-2 flex-1 cursor-pointer accent-[#10B981]"
                    />
                    <span className="w-14 text-right font-mono-tabular text-sm font-medium text-white">
                      {boundary.radiusMeters}m
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#6E7B8A]">
                      Presets
                    </span>
                    {[60, 120, 250, 400].map((radius) => (
                      <button
                        key={radius}
                        type="button"
                        onClick={() => {
                          userAdjustedBoundaryRef.current = true;
                          setBoundary((b) => ({ ...b, radiusMeters: radius }));
                        }}
                        className={`min-h-[44px] rounded-md border px-3 text-[11px] font-medium transition sm:min-h-[36px] sm:px-2.5 ${
                          boundary.radiusMeters === radius
                            ? 'border-[#10B981]/45 bg-[#10B981]/12 text-[#10B981]'
                            : 'border-white/10 bg-[#0B0E11] text-[#9BA7B4] hover:text-white'
                        }`}
                      >
                        {radius}m
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#9BA7B4]">
                    Points placed:{' '}
                    <strong className="font-mono-tabular text-white">
                      {boundary.polygon.length}
                    </strong>
                  </span>
                  {boundary.polygon.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBoundary((b) => ({ ...b, polygon: [] }))}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs text-[#EF4444] hover:bg-white/5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
              )}

              <span className="font-mono-tabular text-[11px] text-[#9BA7B4]">
                {boundary.center.lat.toFixed(5)}, {boundary.center.lng.toFixed(5)}
              </span>
            </div>

            {locationNotice && (
              <p className="text-xs text-[#10B981]">{locationNotice}</p>
            )}
            {gpsError && <p className="text-xs text-[#F59E0B]">{gpsError}</p>}
            {!gpsError && gpsStatus === 'granted' && gpsReading && !locationNotice && (
              <p className="text-xs text-[#9BA7B4]">
                GPS ready · {gpsReading.lat.toFixed(5)}, {gpsReading.lng.toFixed(5)} (±
                {Math.round(gpsReading.accuracy)}m)
              </p>
            )}
          </div>
        </section>

        {/* Configuration Column */}
        <section className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-5">
            <div className="mb-4 flex items-center gap-2.5 border-b border-white/[0.07] pb-4">
              <span className="rounded-md bg-[#10B981]/12 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#10B981]">
                02
              </span>
              <div>
                <div className="text-sm font-semibold text-white">Host &amp; field details</div>
                <div className="text-[10px] text-[#6E7B8A]">
                  Shown in the lobby for your squad
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor="host-name" className="block text-xs font-medium text-[#9BA7B4]">
                  Your name (Host)
                </label>
                <input
                  id="host-name"
                  type="text"
                  maxLength={24}
                  autoComplete="nickname"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rahim"
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3.5 text-base text-white placeholder-[#5C6875] focus:border-[#10B981] focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="zone-label" className="block text-xs font-medium text-[#9BA7B4]">
                  Area name
                </label>
                <input
                  id="zone-label"
                  type="text"
                  maxLength={50}
                  value={boundary.label}
                  onChange={(e) => setBoundary((b) => ({ ...b, label: e.target.value }))}
                  placeholder="e.g. East Field Park"
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3.5 text-base text-white placeholder-[#5C6875] focus:border-[#10B981] focus:outline-none sm:text-sm"
                />
              </div>
            </div>

            <div className="mt-5 border-t border-white/[0.08] pt-4">
              <div className="mb-3 flex items-center gap-2">
                <Target className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span className="text-xs font-semibold text-white">Capture &amp; GPS rules</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[#9BA7B4]">Capture radius</span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={30}
                    value={settings.captureRadiusMeters}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        captureRadiusMeters: Math.max(5, Math.min(30, Number(e.target.value) || 10)),
                      }))
                    }
                    className="min-h-[46px] w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:text-sm"
                  />
                  <span className="text-[#9BA7B4]">m</span>
                </div>
              </div>
              <div>
                <span className="text-[#9BA7B4]">Max GPS error</span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={10}
                    max={50}
                    value={settings.maxCaptureAccuracyMeters}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        maxCaptureAccuracyMeters: Math.max(
                          10,
                          Math.min(50, Number(e.target.value) || 25)
                        ),
                      }))
                    }
                    className="min-h-[46px] w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:text-sm"
                  />
                  <span className="text-[#9BA7B4]">m</span>
                </div>
              </div>
              </div>
            </div>

            <div className="mt-4 border-t border-white/[0.08] pt-4">
              <div className="flex items-center gap-2">
                <Timer className="h-3.5 w-3.5 text-[#F59E0B]" />
                <span className="text-xs font-semibold text-white">
                  Ping intervals &amp; round time limit
                </span>
                <span className="ml-auto hidden text-[10px] text-[#6E7B8A] min-[380px]:inline">
                  Type exact values
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <label className="block min-w-0 rounded-xl border border-white/[0.07] bg-[#0B0E11] px-2.5 py-2">
                  <span className="block text-[10px] leading-tight font-medium text-[#9BA7B4]">
                    Impostor pings
                  </span>
                  <span className="relative mt-1.5 block">
                    <input
                      id="impostor-ping-input"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={timingDraft.impostorPingMinutes}
                      onChange={(e) => syncTimingSetting('impostorPingMinutes', e.target.value)}
                      onBlur={() => normalizeTimingOnBlur('impostorPingMinutes')}
                      aria-label="Impostor ping interval in minutes (1 to 10)"
                      className="min-h-[44px] w-full rounded-lg border border-white/12 bg-[#141920] pr-8 pl-2.5 font-mono-tabular text-base text-white focus:border-[#EF4444] focus:outline-none sm:text-sm"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-[#6E7B8A]">
                      min
                    </span>
                  </span>
                  <span className="mt-1 block text-[9px] leading-tight text-[#6E7B8A]">
                    1–10 min
                  </span>
                </label>

                <label className="block min-w-0 rounded-xl border border-white/[0.07] bg-[#0B0E11] px-2.5 py-2">
                  <span className="block text-[10px] leading-tight font-medium text-[#9BA7B4]">
                    Normal pings
                  </span>
                  <span className="relative mt-1.5 block">
                    <input
                      id="normal-ping-input"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={timingDraft.normalPingMinutes}
                      onChange={(e) => syncTimingSetting('normalPingMinutes', e.target.value)}
                      onBlur={() => normalizeTimingOnBlur('normalPingMinutes')}
                      aria-label="Normal player ping interval in minutes (2 to 20)"
                      className="min-h-[44px] w-full rounded-lg border border-white/12 bg-[#141920] pr-8 pl-2.5 font-mono-tabular text-base text-white focus:border-[#F59E0B] focus:outline-none sm:text-sm"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-[#6E7B8A]">
                      min
                    </span>
                  </span>
                  <span className="mt-1 block text-[9px] leading-tight text-[#6E7B8A]">
                    2–20 min
                  </span>
                </label>

                <label className="block min-w-0 rounded-xl border border-white/[0.07] bg-[#0B0E11] px-2.5 py-2">
                  <span className="block text-[10px] leading-tight font-medium text-[#9BA7B4]">
                    Time limit
                  </span>
                  <span className="relative mt-1.5 block">
                    <input
                      id="time-limit-input"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="None"
                      value={timingDraft.timeLimitMinutes}
                      onChange={(e) => syncTimingSetting('timeLimitMinutes', e.target.value)}
                      onBlur={() => normalizeTimingOnBlur('timeLimitMinutes')}
                      aria-label="Round time limit in minutes (blank for no limit)"
                      className="min-h-[44px] w-full rounded-lg border border-white/12 bg-[#141920] pr-8 pl-2.5 font-mono-tabular text-base text-white placeholder-[#5C6875] focus:border-[#10B981] focus:outline-none sm:text-sm"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-[#6E7B8A]">
                      min
                    </span>
                  </span>
                  <span className="mt-1 block text-[9px] leading-tight text-[#6E7B8A]">
                    1–240 · blank none
                  </span>
                </label>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[10px] font-medium tracking-wider text-[#6E7B8A] uppercase">
                  Limit presets
                </span>
                {([null, 10, 15, 20, 30] as Array<number | null>).map((preset) => {
                  const active =
                    preset === null
                      ? settings.timeLimitSeconds === 0
                      : settings.timeLimitSeconds === preset * 60;
                  return (
                    <button
                      key={preset === null ? 'none' : preset}
                      type="button"
                      onClick={() => setTimeLimitPreset(preset)}
                      className={`min-h-[44px] rounded-lg border px-3 text-[11px] font-medium transition sm:min-h-[34px] sm:px-2.5 ${
                        active
                          ? 'border-[#10B981]/45 bg-[#10B981]/12 text-[#10B981]'
                          : 'border-white/10 bg-[#0B0E11] text-[#9BA7B4] hover:text-white'
                      }`}
                    >
                      {preset === null ? 'No limit' : `${preset}m`}
                    </button>
                  );
                })}
              </div>

              <p className="mt-2.5 text-[11px] leading-relaxed text-[#9BA7B4]">
                Targets refresh for the Impostor every{' '}
                <strong className="text-white">
                  {formatIntervalSeconds(settings.impostorPingIntervalSeconds)}
                </strong>
                ; Normal Players see the Impostor every{' '}
                <strong className="text-white">
                  {formatIntervalSeconds(settings.normalPingIntervalSeconds)}
                </strong>
                . Round limit:{' '}
                <strong className="text-white">
                  {formatTimeLimitLabel(settings.timeLimitSeconds)}
                </strong>
                .
              </p>
            </div>
          </div>

          {/* Mandatory Ground-Level Safety Declaration */}
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-5">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <span className="rounded-md bg-[#F59E0B]/12 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#F59E0B]">
                03
              </span>
              <ShieldCheck className="h-4 w-4 text-[#10B981]" />
              Ground-level safety rules
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#9BA7B4]">
              This area must be safe for foot movement on ground level only. Exclude rooftops,
              balconies, elevated structures, climbing spots, restricted buildings, and active
              roads. Height is never tracked using GPS altitude.
            </p>
            <button
              type="button"
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  groundLevelSafetyConfirmed: !s.groundLevelSafetyConfirmed,
                }))
              }
              className={`mt-4 flex min-h-[44px] w-full items-start gap-3 rounded-xl border bg-[#0B0E11] p-3 text-left text-xs text-[#E6EDF3] transition ${
                !settings.groundLevelSafetyConfirmed &&
                (localError || '').toLowerCase().includes('ground-level')
                  ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/40'
                  : 'border-white/12 hover:border-white/25'
              }`}
            >
              {settings.groundLevelSafetyConfirmed ? (
                <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
              ) : (
                <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#9BA7B4]" />
              )}
              <span>
                I confirm the selected playing area is safe, ground-level only, and free of
                dangerous elevated locations or traffic roads.
              </span>
            </button>
          </div>

          {(localError || lastError) && (
            <div className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {localError || lastError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#9BA7B4]">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[#10B981]" /> 2+ players
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Target className="h-3.5 w-3.5 text-[#38BDF8]" /> {settings.captureRadiusMeters}m capture
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#F59E0B]" /> ±{settings.maxCaptureAccuracyMeters}m GPS
            </span>
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98]"
          >
            Open Lobby &amp; Get Room Code
            <ArrowRight className="h-5 w-5" />
          </button>
        </section>
      </form>
    </div>
  );
};

interface JoinGameScreenProps {
  defaultName: string;
  initialRoomCode?: string;
  gpsStatus: GpsPermissionState;
  gpsReading: GpsReading | null;
  gpsError: string | null;
  isLocating: boolean;
  lastError: string | null;
  socketStatus: string;
  onRequestGps: () => Promise<GpsReading | null>;
  onJoin: (roomCode: string, playerName: string) => void;
  onBack: () => void;
}

export const JoinGameScreen: React.FC<JoinGameScreenProps> = ({
  defaultName,
  initialRoomCode = '',
  gpsStatus,
  gpsReading,
  gpsError,
  isLocating,
  lastError,
  socketStatus,
  onRequestGps,
  onJoin,
  onBack,
}) => {
  const [name, setName] = useState(defaultName);
  const [roomCode, setRoomCode] = useState(() => extractRoomCode(initialRoomCode));
  const [localError, setLocalError] = useState<string | null>(null);
  const [roomCheck, setRoomCheck] = useState<{
    status: 'idle' | 'checking' | 'found' | 'not_found' | 'in_progress';
    message: string;
  }>({ status: 'idle', message: '' });

  useEffect(() => {
    const normalized = extractRoomCode(initialRoomCode);
    if (normalized) {
      setRoomCode(normalized);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    const code = extractRoomCode(roomCode);
    if (code.length !== 6) {
      setRoomCheck({ status: 'idle', message: '' });
      return;
    }
    let cancelled = false;
    setRoomCheck({ status: 'checking', message: 'Checking room...' });
    fetch(`/api/rooms/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.exists) {
          if (data.phase === 'LOBBY') {
            setRoomCheck({
              status: 'found',
              message: `Room found · ${data.playerCount} player${data.playerCount === 1 ? '' : 's'} waiting`,
            });
          } else if (data.phase === 'ACTIVE') {
            setRoomCheck({
              status: 'in_progress',
              message: 'This game has already started.',
            });
          } else {
            setRoomCheck({
              status: 'not_found',
              message: 'This room has already ended.',
            });
          }
        } else {
          setRoomCheck({
            status: 'not_found',
            message:
              data?.message ||
              `Room ${code} was not found on this server. Open the exact same app URL as the Host.`,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRoomCheck({ status: 'idle', message: '' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const handleRoomInputChange = (raw: string) => {
    setRoomCode(extractRoomCode(raw));
    setLocalError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleanedCode = extractRoomCode(roomCode);
    if (!name.trim()) {
      setLocalError('Enter your player name.');
      return;
    }
    if (cleanedCode.length !== 6) {
      setLocalError('Enter a valid 6-character room code or paste the full invitation link.');
      return;
    }
    if (socketStatus !== 'connected') {
      setLocalError('Still connecting to the game server. Please wait a moment and try again.');
      return;
    }
    onJoin(cleanedCode, name.trim());
  };

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11]">
      <header className="safe-top sticky top-0 z-30 border-b border-white/[0.07] bg-[#0B0E11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-8">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-sm text-[#9BA7B4] transition hover:text-white sm:gap-2 sm:px-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#38BDF8]/30 bg-[#38BDF8]/10 min-[360px]:flex">
              <LogIn className="h-4 w-4 text-[#38BDF8]" />
            </span>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate font-display text-base font-bold tracking-wide text-white sm:text-xl">
                Join Game
              </h1>
              <p className="hidden text-[10px] font-medium tracking-[0.14em] text-[#6E7B8A] sm:block">
                ENTER CODE · CONNECT · PLAY
              </p>
            </div>
          </div>
          <span className="hidden w-16 shrink-0 sm:block" />
        </div>
      </header>

      <main className="safe-bottom relative mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-6 sm:px-5 sm:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[300px] bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.12),transparent_65%)]"
        />
        <form
          onSubmit={handleSubmit}
          className="relative rounded-2xl border border-white/10 bg-[#141920] p-4 shadow-2xl shadow-black/30 sm:rounded-3xl sm:p-8"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#38BDF8]/25 bg-[#38BDF8]/10">
              <Users className="h-5 w-5 text-[#38BDF8]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold tracking-wide text-white sm:text-3xl">
                Enter room details
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#9BA7B4] sm:text-xs">
                Use the 6-character Room Code or paste the full invite link from the Host.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="join-name" className="block text-xs font-medium text-[#9BA7B4]">
                Player name
              </label>
              <input
                id="join-name"
                type="text"
                maxLength={24}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nadia"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-4 text-base text-white placeholder-[#5C6875] focus:border-[#10B981] focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="join-code" className="block text-xs font-medium text-[#9BA7B4]">
                6-character room code or invitation link
              </label>
              <input
                id="join-code"
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={roomCode}
                onChange={(e) => handleRoomInputChange(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) {
                    e.preventDefault();
                    handleRoomInputChange(pasted);
                  }
                }}
                placeholder="AB12CD"
                className="mt-1.5 min-h-[54px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 text-center font-mono-tabular text-xl font-semibold tracking-[0.2em] text-white placeholder-[#3D4752] focus:border-[#10B981] focus:outline-none sm:px-4 sm:text-2xl sm:tracking-[0.28em]"
              />
              {roomCheck.status !== 'idle' && (
                <p
                  className={`mt-2 flex items-start gap-1.5 text-xs ${
                    roomCheck.status === 'found'
                      ? 'text-[#10B981]'
                      : roomCheck.status === 'checking'
                      ? 'text-[#9BA7B4]'
                      : 'text-[#F59E0B]'
                  }`}
                >
                  <span
                    className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                      roomCheck.status === 'found'
                        ? 'bg-[#10B981]'
                        : roomCheck.status === 'checking'
                        ? 'animate-pulse bg-[#9BA7B4]'
                        : 'bg-[#F59E0B]'
                    }`}
                  />
                  {roomCheck.message}
                </p>
              )}
            </div>
          </div>

          {/* Transparent Location Permission & Live Location Readiness */}
          <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#0B0E11] p-3.5 sm:mt-6 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">Live GPS location</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#9BA7B4]">
                  Used only during an active game to verify boundaries, captures, and scheduled
                  pings. Deleted automatically when the match ends.
                </p>
              </div>
              <button
                type="button"
                onClick={onRequestGps}
                disabled={isLocating}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/12 px-3 text-xs font-medium text-[#38BDF8] hover:bg-white/5 disabled:opacity-60 whitespace-nowrap sm:w-auto"
              >
                <MapPinPlus className="h-3.5 w-3.5" />
                {isLocating ? 'Locating' : gpsStatus === 'granted' ? 'Refresh' : 'Add Live'}
              </button>
            </div>
            {gpsStatus === 'granted' && gpsReading && (
              <p className="mt-2 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[#10B981]/20 bg-[#10B981]/[0.07] px-2.5 py-1.5 font-mono-tabular text-[11px] break-words text-[#10B981]">
                <Target className="h-3 w-3 shrink-0" />
                Ready · {gpsReading.lat.toFixed(5)}, {gpsReading.lng.toFixed(5)} (±
                {Math.round(gpsReading.accuracy)}m)
              </p>
            )}
            {gpsError && <p className="mt-2 text-[11px] text-[#F59E0B]">{gpsError}</p>}
          </div>

          {(localError || lastError) && (
            <div className="mt-4 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {localError || lastError}
            </div>
          )}

          <button
            type="submit"
            disabled={socketStatus !== 'connected'}
            className="mt-6 inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98] disabled:opacity-50"
          >
            {socketStatus === 'connected' ? (
              <>
                <LogIn className="h-5 w-5" />
                Join Lobby
              </>
            ) : socketStatus === 'connecting' ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#0B0E11]/30 border-t-[#0B0E11]" />
                Connecting to Server...
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4" />
                Server Offline — Retrying
              </>
            )}
          </button>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[10px] text-[#6E7B8A]">
            {socketStatus === 'connected' ? (
              <>
                <Wifi className="h-3 w-3 text-[#10B981]" /> Realtime game server connected
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 text-[#F59E0B]" /> Waiting for the game server
              </>
            )}
          </p>
        </form>
      </main>
    </div>
  );
};
