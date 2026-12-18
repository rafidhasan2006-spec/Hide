import React, { useEffect, useState } from 'react';
import {
  BatteryLow,
  Check,
  Copy,
  Link2,
  LogOut,
  MapPinPlus,
  Play,
  Shield,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { TacticalMap, type MapFocusTarget } from '../components/TacticalMap.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { GpsReading } from '../lib/useDeviceTelemetry.ts';
import type { GameBoundary, GameSettings, RoomStatePayload } from '../shared/types.ts';

const IMPOSTOR_IMG = '/src/assets/images/role_impostor_emblem_1797618406721.jpg';
const PLAYER_IMG = '/src/assets/images/role_player_emblem_1797618406616.jpg';

interface LobbyScreenProps {
  state: RoomStatePayload;
  ownLocation: GpsReading | null;
  lastError: string | null;
  onStartGame: () => void;
  onEndLobby: () => void;
  onUpdateBoundary: (boundary: GameBoundary) => void;
  onUpdateSettings?: (settings: Partial<GameSettings>) => void;
  onRequestGps: () => Promise<GpsReading | null>;
  isLocating?: boolean;
  onLeaveLobbyLocal: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  state,
  ownLocation,
  lastError,
  onStartGame,
  onEndLobby,
  onUpdateBoundary,
  onUpdateSettings,
  onRequestGps,
  isLocating = false,
  onLeaveLobbyLocal,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [joinUrls, setJoinUrls] = useState<string[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);

  const isLocalHost =
    typeof window !== 'undefined' &&
    /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      window.location.hostname
    );
  const isDevPreview =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');
  const shareOrigin =
    typeof window !== 'undefined'
      ? isLocalHost && joinUrls.length > 0
        ? joinUrls[0]
        : window.location.origin
      : joinUrls[0] || '';
  const inviteUrl = shareOrigin ? `${shareOrigin.replace(/\/$/, '')}/?room=${state.roomCode}` : '';

  const fallbackCopyText = (text: string): boolean => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  };

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to execCommand fallback (iframes / WebViews)
    }
    return fallbackCopyText(text);
  };

  const handleAddLiveLocation = async () => {
    const fix = await onRequestGps();
    if (!fix) return;
    setFocusTarget({ lat: fix.lat, lng: fix.lng, zoom: 18, key: Date.now() });
    if (state.self.isHost) {
      if (state.boundary.shape === 'POLYGON') {
        onUpdateBoundary({
          ...state.boundary,
          center: { lat: fix.lat, lng: fix.lng },
          polygon: [...state.boundary.polygon, { lat: fix.lat, lng: fix.lng }],
        });
      } else {
        onUpdateBoundary({
          ...state.boundary,
          center: { lat: fix.lat, lng: fix.lng },
        });
      }
    }
  };

  useEffect(() => {
    if (!isLocalHost) return;
    fetch('/api/network')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.joinUrls) && data.joinUrls.length > 0) {
          setJoinUrls(data.joinUrls as string[]);
        }
      })
      .catch(() => {
        // Fallback already uses window.location.origin
      });
  }, [isLocalHost]);

  const copyCode = async () => {
    const ok = await copyTextSafely(state.roomCode);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const copyInviteLink = async () => {
    if (!inviteUrl) return;
    const ok = await copyTextSafely(inviteUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const canStart =
    state.self.isHost &&
    state.players.length >= 2 &&
    state.settings.groundLevelSafetyConfirmed;

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11]">
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
          <div className="font-display text-xl font-bold tracking-wide text-white whitespace-nowrap">
            Game Lobby
          </div>
          <div className="flex items-center gap-2">
            {state.self.isHost ? (
              <button
                type="button"
                onClick={() => setConfirmEnd(true)}
                className="min-h-[38px] rounded-lg border border-white/12 px-3 text-xs font-medium text-[#FCA5A5] hover:bg-[#EF4444]/10 whitespace-nowrap"
              >
                Close Room
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeaveLobbyLocal}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 px-3 text-xs font-medium text-[#9BA7B4] hover:text-white whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                Exit Lobby
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-4 py-6 sm:px-8 lg:grid-cols-12">
        {/* Room Code & Players */}
        <section className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-6">
            <div className="text-xs font-medium text-[#9BA7B4]">Share Room Code</div>
            <div className="mt-2 flex items-center justify-between gap-4">
              <div className="font-mono-tabular text-4xl font-semibold tracking-[0.2em] text-white sm:text-5xl">
                {state.roomCode}
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-[#0B0E11] px-4 text-xs font-medium text-white transition hover:bg-white/5 whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-[#10B981]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#9BA7B4]" />
                    Copy
                  </>
                )}
              </button>
            </div>
            {inviteUrl && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E11] px-3 py-2">
                  <span className="min-w-0 truncate font-mono-tabular text-[11px] text-[#10B981]">
                    {inviteUrl}
                  </span>
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-white hover:bg-white/5 whitespace-nowrap"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3 w-3 text-[#10B981]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3 w-3 text-[#9BA7B4]" />
                        Invite Link
                      </>
                    )}
                  </button>
                </div>
                {isDevPreview && (
                  <p className="text-[11px] text-[#9BA7B4]">
                    All players must open this exact same app URL (if inviting others outside this
                    editor, create the room on the Shared App URL).
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Connected Players</h2>
              <span className="font-mono-tabular text-xs text-[#9BA7B4]">
                {state.players.length} joined
              </span>
            </div>

            <ul className="mt-3 divide-y divide-white/[0.06]">
              {state.players.map((p) => (
                <li
                  key={p.id}
                  className="flex min-h-[54px] items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-white">
                        {p.name}
                      </span>
                      {p.id === state.self.id && (
                        <span className="text-[11px] text-[#9BA7B4]">(You)</span>
                      )}
                      {p.isHost && (
                        <span className="text-[11px] font-medium text-[#10B981]">Host</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#9BA7B4]">
                      <span>
                        {p.gpsReady
                          ? `GPS Ready${p.lastAccuracyMeters ? ` (±${p.lastAccuracyMeters}m)` : ''}`
                          : 'GPS Pending'}
                      </span>
                      {p.lowBattery && (
                        <span className="inline-flex items-center gap-1 text-[#F59E0B]">
                          · <BatteryLow className="h-3 w-3" /> Low battery
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs shrink-0">
                    {p.connection === 'CONNECTED' ? (
                      <span className="inline-flex items-center gap-1 text-[#10B981]">
                        <Wifi className="h-3.5 w-3.5" />
                        Online
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#F59E0B]">
                        <WifiOff className="h-3.5 w-3.5" />
                        {p.connection === 'RECONNECTING' ? 'Reconnecting' : 'Offline'}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {lastError && (
            <div className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {lastError}
            </div>
          )}

          {state.self.isHost ? (
            <div className="space-y-2.5">
              {!state.settings.groundLevelSafetyConfirmed && onUpdateSettings && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ groundLevelSafetyConfirmed: true })
                  }
                  className="min-h-[42px] w-full rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 text-xs font-medium text-[#FDE68A] hover:bg-[#F59E0B]/20"
                >
                  Confirm Ground-Level Safety Rules to Enable Start
                </button>
              )}
              <button
                type="button"
                onClick={onStartGame}
                disabled={!canStart}
                className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-5 w-5 fill-current" />
                Start Game
              </button>
              <p className="text-center text-xs text-[#9BA7B4]">
                {state.players.length < 2
                  ? `Waiting for ${2 - state.players.length} more player to join (${state.players.length}/2 minimum).`
                  : state.settings.groundLevelSafetyConfirmed
                  ? `Ready to launch with ${state.players.length} players. One random Impostor will be assigned.`
                  : 'Confirm ground-level safety rules above to launch.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#141920] px-4 py-4 text-center text-sm text-[#9BA7B4]">
              Waiting for Host to start the match. Roles are assigned privately and randomly.
            </div>
          )}
        </section>

        {/* Boundary Preview */}
        <section className="flex flex-col gap-3 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">{state.boundary.label}</h2>
              <p className="text-xs text-[#9BA7B4]">
                {state.boundary.shape === 'CIRCLE'
                  ? `Circular boundary · ${state.boundary.radiusMeters}m radius`
                  : `Custom polygon · ${state.boundary.polygon.length} vertices`}
                {' · '}
                Capture {state.settings.captureRadiusMeters}m
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddLiveLocation}
              disabled={isLocating}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#38BDF8] px-3 text-xs font-semibold text-[#0B0E11] hover:bg-[#56C9FA] disabled:opacity-60 whitespace-nowrap"
            >
              <MapPinPlus className="h-3.5 w-3.5" />
              {isLocating
                ? 'Locating...'
                : state.self.isHost && state.boundary.shape === 'POLYGON'
                ? 'Add Live Point'
                : 'Add Live Location'}
            </button>
          </div>

          <TacticalMap
            boundary={state.boundary}
            ownLocation={ownLocation}
            editable={state.self.isHost}
            onChangeBoundary={state.self.isHost ? onUpdateBoundary : undefined}
            focusTarget={focusTarget}
            onRequestGps={handleAddLiveLocation}
            className="h-[360px] sm:h-[420px] lg:h-[520px] lg:min-h-[440px]"
          />

          <p className="text-xs text-[#9BA7B4]">
            Ground-level safety confirmed · No countdown timer · No pause during active play ·
            No proximity alerts when Impostor approaches.
          </p>
        </section>
      </main>

      <ConfirmDialog
        open={confirmEnd}
        title="Close this lobby?"
        description="Closing the lobby disconnects all waiting players and deletes this room code."
        confirmLabel="Close Room"
        onConfirm={() => {
          setConfirmEnd(false);
          onEndLobby();
        }}
        onCancel={() => setConfirmEnd(false)}
      />
    </div>
  );
};

interface RoleRevealScreenProps {
  role: 'IMPOSTOR' | 'NORMAL';
  impostorPingMinutes: number;
  normalPingMinutes: number;
  captureRadiusMeters: number;
  onContinue: () => void;
}

export const RoleRevealScreen: React.FC<RoleRevealScreenProps> = ({
  role,
  impostorPingMinutes,
  normalPingMinutes,
  captureRadiusMeters,
  onContinue,
}) => {
  const isImpostor = role === 'IMPOSTOR';
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center bg-[#0B0E11] px-5 py-10">
      <div className="w-full max-w-md rounded-3xl border border-white/12 bg-[#141920] p-7 text-center sm:p-9">
        <p className="text-xs font-medium tracking-wider text-[#9BA7B4]">
          Private role assignment · Keep screen hidden
        </p>

        <div className="relative mx-auto mt-6 flex h-40 w-40 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#0B0E11]">
          {!imgFailed ? (
            <img
              src={isImpostor ? IMPOSTOR_IMG : PLAYER_IMG}
              alt={isImpostor ? 'Impostor tactical emblem' : 'Normal Player shield emblem'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : isImpostor ? (
            <ShieldAlert className="h-16 w-16 text-[#EF4444]" />
          ) : (
            <Shield className="h-16 w-16 text-[#10B981]" />
          )}
        </div>

        <h1
          className={`mt-6 font-display text-5xl font-bold tracking-wide ${
            isImpostor ? 'text-[#EF4444]' : 'text-[#10B981]'
          }`}
        >
          {isImpostor ? 'Impostor' : 'Normal Player'}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-[#CBD5E1]">
          {isImpostor
            ? `Find and capture every Normal Player inside the permitted ground-level area. Verified captures happen automatically within ${captureRadiusMeters} meters.`
            : 'Hide inside the permitted ground-level area and avoid being captured. Do not reveal your position.'}
        </p>

        <div className="mt-6 space-y-2 border-t border-white/[0.08] pt-5 text-left text-xs text-[#9BA7B4]">
          <p>
            <strong className="text-white">Location updates:</strong>{' '}
            {isImpostor
              ? `Approximate positions of active players refresh every ${impostorPingMinutes} minutes.`
              : `Impostor approximate position refreshes every ${normalPingMinutes} minutes.`}
          </p>
          <p>
            <strong className="text-white">Rules:</strong> No time limit, no pause, and no
            proximity alerts when players are near.
          </p>
          <p>
            <strong className="text-white">Safety:</strong> Stay strictly on ground level.
            Avoid rooftops, balconies, elevated structures, and roads.
          </p>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className={`mt-7 min-h-[52px] w-full rounded-xl text-base font-semibold transition active:scale-[0.98] ${
            isImpostor
              ? 'bg-[#EF4444] text-white hover:bg-[#F25959]'
              : 'bg-[#10B981] text-[#0B0E11] hover:bg-[#16CC90]'
          }`}
        >
          Enter Active Match
        </button>
      </div>
    </div>
  );
};
