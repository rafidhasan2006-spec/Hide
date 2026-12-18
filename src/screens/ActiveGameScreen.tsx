import React, { useState } from 'react';
import {
  AlertTriangle,
  BatteryLow,
  Check,
  Compass,
  LogOut,
  Map as MapIcon,
  MapPinPlus,
  OctagonX,
  Shield,
  ShieldAlert,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { TacticalMap, type MapFocusTarget } from '../components/TacticalMap.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { BoundaryWarningState, SocketStatus } from '../lib/useGameSocket.ts';
import type { GpsPermissionState, GpsReading } from '../lib/useDeviceTelemetry.ts';
import {
  distanceOutsideBoundaryMeters,
  formatClockTime,
  isInsideBoundary,
  type PlayerPublicInfo,
  type RoomStatePayload,
} from '../shared/types.ts';

type ActiveTab = 'play' | 'map' | 'players';

interface ActiveGameScreenProps {
  state: RoomStatePayload;
  socketStatus: SocketStatus;
  gpsStatus: GpsPermissionState;
  gpsError: string | null;
  ownLocation: GpsReading | null;
  batteryLevel: number | null;
  lowBattery: boolean;
  boundaryWarning: BoundaryWarningState | null;
  spoofWarning: string | null;
  isLocating?: boolean;
  lastLocationSentAt: number | null;
  onRequestGps: () => Promise<GpsReading | null>;
  onSendLiveLocation: () => Promise<GpsReading | null>;
  onLeaveGame: () => void;
  onRequestRejoin: () => void;
  onAuthorizeRejoin: (playerId: string, approve: boolean) => void;
  onEndGame: () => void;
}

function statusMeta(player: PlayerPublicInfo): { label: string; colorClass: string } {
  switch (player.status) {
    case 'ACTIVE':
      return { label: 'Active', colorClass: 'text-[#10B981]' };
    case 'CAPTURED':
      return { label: 'Captured', colorClass: 'text-[#EF4444]' };
    case 'LEFT':
      return { label: 'Left', colorClass: 'text-[#F59E0B]' };
    case 'OUT':
      return { label: 'Out (Boundary)', colorClass: 'text-[#F59E0B]' };
    case 'DISCONNECTED_OUT':
      return { label: 'Out (Offline)', colorClass: 'text-[#9BA7B4]' };
  }
}

export const ActiveGameScreen: React.FC<ActiveGameScreenProps> = ({
  state,
  socketStatus,
  gpsStatus,
  gpsError,
  ownLocation,
  batteryLevel,
  lowBattery,
  boundaryWarning,
  spoofWarning,
  isLocating = false,
  lastLocationSentAt,
  onRequestGps,
  onSendLiveLocation,
  onLeaveGame,
  onRequestRejoin,
  onAuthorizeRejoin,
  onEndGame,
}) => {
  const [tab, setTab] = useState<ActiveTab>('play');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);

  const handleUpdateLiveLocation = async () => {
    const fix = await onSendLiveLocation();
    if (fix) {
      setFocusTarget({ lat: fix.lat, lng: fix.lng, zoom: 18, key: Date.now() });
    }
  };

  const isImpostor = state.self.role === 'IMPOSTOR';
  const isEliminated = state.self.status !== 'ACTIVE';
  const pingIntervalMin = Math.round(state.pings.intervalSeconds / 60);
  const pendingRejoins = state.players.filter((p) => p.rejoinRequested && p.status === 'LEFT');
  const ownAccuracy = ownLocation ? Math.round(ownLocation.accuracy) : null;
  const accuracyQuality =
    ownAccuracy === null
      ? null
      : ownAccuracy <= 15
      ? { label: 'High', colorClass: 'text-[#10B981]' }
      : ownAccuracy <= 30
      ? { label: 'Moderate', colorClass: 'text-[#F59E0B]' }
      : { label: 'Low', colorClass: 'text-[#EF4444]' };
  const ownInsideBoundary = ownLocation
    ? isInsideBoundary({ lat: ownLocation.lat, lng: ownLocation.lng }, state.boundary)
    : null;
  const ownOutsideMeters = ownLocation
    ? Math.round(
        distanceOutsideBoundaryMeters({ lat: ownLocation.lat, lng: ownLocation.lng }, state.boundary)
      )
    : 0;

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11] pb-[68px] lg:pb-0">
      {/* Compact Sticky Top Bar (52px) — No countdown timer, No pause button */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[52px] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {isImpostor ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#EF4444]" />
            ) : (
              <Shield className="h-4 w-4 shrink-0 text-[#10B981]" />
            )}
            <span
              className={`font-display text-lg font-bold tracking-wide whitespace-nowrap ${
                isImpostor ? 'text-[#EF4444]' : 'text-[#10B981]'
              }`}
            >
              {isImpostor ? 'Impostor' : 'Normal Player'}
            </span>
            <span className="hidden text-xs text-[#6E7B8A] sm:inline">·</span>
            <span className="hidden font-mono-tabular text-xs text-[#9BA7B4] sm:inline">
              {state.roomCode}
            </span>
          </div>

          {/* Desktop navigation links */}
          <nav className="hidden items-center gap-6 text-sm lg:flex">
            <button
              type="button"
              onClick={() => setTab('play')}
              className={`whitespace-nowrap transition ${
                tab === 'play' ? 'font-semibold text-white' : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              {isImpostor ? 'Hunt View' : 'Hide View'}
            </button>
            <button
              type="button"
              onClick={() => setTab('map')}
              className={`whitespace-nowrap transition ${
                tab === 'map' ? 'font-semibold text-white' : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              Interactive Map
            </button>
            <button
              type="button"
              onClick={() => setTab('players')}
              className={`whitespace-nowrap transition ${
                tab === 'players' ? 'font-semibold text-white' : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              Players ({state.counts.activeNormal + 1})
              {pendingRejoins.length > 0 && state.self.isHost ? ` · ${pendingRejoins.length} req` : ''}
            </button>
          </nav>

          {/* Quiet live telemetry (GPS accuracy, battery, connection) */}
          <div className="flex items-center gap-3 text-[11px] font-mono-tabular text-[#9BA7B4] shrink-0">
            <span className={ownLocation ? 'text-[#E6EDF3]' : 'text-[#F59E0B]'}>
              {ownLocation ? `±${Math.round(ownLocation.accuracy)}m` : 'No GPS'}
            </span>
            {batteryLevel !== null && (
              <span className={lowBattery ? 'inline-flex items-center gap-1 text-[#F59E0B]' : ''}>
                {lowBattery && <BatteryLow className="h-3.5 w-3.5" />}
                {batteryLevel}%
              </span>
            )}
            <span
              className={
                socketStatus === 'connected' ? 'text-[#10B981]' : 'text-[#F59E0B]'
              }
              title={socketStatus === 'connected' ? 'Network Connected' : 'Reconnecting'}
            >
              {socketStatus === 'connected' ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
            </span>
          </div>
        </div>
      </header>

      {/* Critical Non-Proximity Warnings */}
      <div className="mx-auto w-full max-w-7xl space-y-2 px-4 pt-3 empty:hidden sm:px-6">
        {lowBattery && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#FDE68A]">
            <BatteryLow className="h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              Low battery ({batteryLevel}%). Keep your screen brightness moderate to stay connected
              during the match.
            </span>
          </div>
        )}

        {boundaryWarning && state.self.status === 'ACTIVE' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/15 px-4 py-3 text-xs text-[#FECACA]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <div>
              <div className="font-semibold text-white">Outside permitted boundary</div>
              <p className="mt-0.5">{boundaryWarning.message}</p>
            </div>
          </div>
        )}

        {spoofWarning && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#FDE68A]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <div>
              <div className="font-semibold text-white">GPS reading flagged</div>
              <p className="mt-0.5">{spoofWarning} Readings are excluded from capture checks.</p>
            </div>
          </div>
        )}

        {(gpsStatus === 'denied' || gpsError) && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/12 bg-[#141920] px-4 py-2.5 text-xs text-[#CBD5E1]">
            <span>{gpsError || 'GPS permission is required during active play.'}</span>
            <button
              type="button"
              onClick={onRequestGps}
              className="min-h-[34px] shrink-0 rounded-lg bg-[#38BDF8]/15 px-3 font-medium text-[#38BDF8] whitespace-nowrap"
            >
              Retry GPS
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-4 sm:px-6">
        {/* Eliminated / Left Banner */}
        {isEliminated && (
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/12 bg-[#141920] p-5 sm:flex-row sm:items-center">
            <div>
              <div
                className={`font-display text-2xl font-bold tracking-wide ${
                  state.self.status === 'CAPTURED' ? 'text-[#EF4444]' : 'text-[#F59E0B]'
                }`}
              >
                {state.self.status === 'CAPTURED'
                  ? 'You have been captured'
                  : state.self.status === 'LEFT'
                  ? 'You left this game'
                  : 'You are out of play'}
              </div>
              <p className="mt-1 text-xs text-[#9BA7B4]">
                {state.self.status === 'CAPTURED'
                  ? 'You are removed from active gameplay. Stay safely within the area until the match concludes.'
                  : state.self.status === 'LEFT'
                  ? 'You cannot rejoin this active session without Host authorization. Your status is recorded as LEFT, not CAPTURED.'
                  : 'You were eliminated after remaining outside the permitted boundary.'}
              </p>
            </div>
            {state.self.status === 'LEFT' && !state.self.isHost && (
              <button
                type="button"
                onClick={onRequestRejoin}
                disabled={state.self.rejoinRequested}
                className="min-h-[44px] shrink-0 rounded-xl border border-white/15 bg-[#0B0E11] px-4 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-60 whitespace-nowrap"
              >
                {state.self.rejoinRequested ? 'Rejoin Requested' : 'Request Rejoin'}
              </button>
            )}
          </div>
        )}

        {/* TAB 1: IMPOSTOR / NORMAL PLAYER GAME SCREEN */}
        {tab === 'play' && (
          <div className="grid flex-1 grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Primary Map & Scheduled Ping Card */}
            <section className="flex flex-col gap-4 lg:col-span-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-xs text-[#9BA7B4]">
                    {isImpostor
                      ? `Normal Player positions update every ${pingIntervalMin} min`
                      : `Impostor position updates every ${pingIntervalMin} min`}
                    {' · '}
                    Last update:{' '}
                    <span className="font-mono-tabular text-white">
                      {formatClockTime(state.pings.lastUpdatedAt)}
                    </span>
                  </div>
                  <h1 className="mt-1 font-display text-3xl font-bold tracking-wide text-white">
                    {isImpostor ? 'Track active targets' : 'Stay hidden on ground level'}
                  </h1>
                </div>

                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 text-xs font-semibold text-[#FDE68A] transition hover:bg-[#F59E0B]/20 whitespace-nowrap"
                  >
                    <LogOut className="h-4 w-4 text-[#F59E0B]" />
                    Leave Game
                  </button>
                )}
              </div>

              <TacticalMap
                boundary={state.boundary}
                ownLocation={ownLocation}
                pings={state.pings.markers}
                focusTarget={focusTarget}
                refreshKey={tab}
                onRequestGps={handleUpdateLiveLocation}
                className="h-[360px] sm:h-[440px] lg:h-[490px]"
              />

              {/* Live Location Data & One-Tap Refresh */}
              {state.self.status === 'ACTIVE' && (
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-white">Your live location</div>
                    <button
                      type="button"
                      onClick={handleUpdateLiveLocation}
                      disabled={isLocating}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#38BDF8] px-3.5 text-xs font-semibold text-[#0B0E11] hover:bg-[#56C9FA] disabled:opacity-60 whitespace-nowrap"
                    >
                      <MapPinPlus className="h-3.5 w-3.5" />
                      {isLocating ? 'Locating...' : 'Update Live Location'}
                    </button>
                  </div>

                  {ownLocation && accuracyQuality ? (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/70 px-3 py-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-[#6E7B8A]">
                          Coordinates
                        </div>
                        <div className="mt-0.5 font-mono-tabular text-xs font-medium text-white">
                          {ownLocation.lat.toFixed(6)}, {ownLocation.lng.toFixed(6)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/70 px-3 py-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-[#6E7B8A]">
                          GPS Accuracy
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-xs font-medium text-white">
                          <span>±{ownAccuracy}m</span>
                          <span className={`font-sans text-[11px] ${accuracyQuality.colorClass}`}>
                            ({accuracyQuality.label})
                          </span>
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/70 px-3 py-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-[#6E7B8A]">
                          Boundary Status
                        </div>
                        <div
                          className={`mt-0.5 text-xs font-medium ${
                            ownInsideBoundary ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          {ownInsideBoundary
                            ? 'Inside boundary'
                            : `Outside by ${ownOutsideMeters}m`}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[#9BA7B4]">
                      Waiting for your first GPS fix. Tap Update Live Location to fetch and share
                      your current position with the game server.
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9BA7B4]">
                    <span>
                      Last fix:{' '}
                      <span className="font-mono-tabular text-[#E6EDF3]">
                        {formatClockTime(ownLocation?.timestamp ?? null)}
                      </span>
                    </span>
                    <span>
                      Sent to server:{' '}
                      <span className="font-mono-tabular text-[#E6EDF3]">
                        {formatClockTime(lastLocationSentAt)}
                      </span>
                    </span>
                  </div>
                </div>
              )}

              {/* Scheduled Ping List */}
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {isImpostor ? 'Latest scheduled target pings' : 'Latest Impostor ping'}
                  </span>
                  <span className="font-mono-tabular text-[#9BA7B4]">
                    {state.pings.markers.length} visible
                  </span>
                </div>
                {state.pings.markers.length === 0 ? (
                  <p className="mt-2 text-xs text-[#9BA7B4]">
                    {state.pings.lastUpdatedAt === null
                      ? isImpostor
                        ? `First approximate location snapshot arrives ${pingIntervalMin} minutes after game start. No live tracking between intervals.`
                        : `The Impostor's approximate position is revealed strictly every ${pingIntervalMin} minutes after game start.`
                      : 'No active player positions were recorded during the last scheduled update.'}
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-white/[0.06] text-xs">
                    {state.pings.markers.map((marker) => (
                      <li
                        key={marker.playerId}
                        className="flex items-center justify-between py-2"
                      >
                        <span className="font-medium text-white">{marker.playerName}</span>
                        <span className="font-mono-tabular text-[#9BA7B4]">
                          Approx. ±{Math.round(marker.approximateRadiusMeters)}m ·{' '}
                          {formatClockTime(marker.timestamp)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Right Status Panel */}
            <aside className="flex flex-col gap-4 lg:col-span-4">
              {/* Live Player Counters */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                  <div className="text-xs text-[#9BA7B4]">Active Hiders</div>
                  <div className="mt-1 font-mono-tabular text-3xl font-semibold text-[#10B981]">
                    {state.counts.activeNormal}
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                  <div className="text-xs text-[#9BA7B4]">Captured</div>
                  <div className="mt-1 font-mono-tabular text-3xl font-semibold text-[#EF4444]">
                    {state.counts.capturedNormal}
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                  <div className="text-xs text-[#9BA7B4]">Left Game</div>
                  <div className="mt-1 font-mono-tabular text-3xl font-semibold text-[#F59E0B]">
                    {state.counts.leftNormal}
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
                  <div className="text-xs text-[#9BA7B4]">Out (Boundary)</div>
                  <div className="mt-1 font-mono-tabular text-3xl font-semibold text-[#CBD5E1]">
                    {state.counts.outNormal}
                  </div>
                </div>
              </div>

              {/* Event Log (Captures, Leaves, Boundary Out, Connections) */}
              <div className="flex flex-1 flex-col rounded-2xl border border-white/10 bg-[#141920] p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Match Updates</h2>
                  <span className="text-[11px] text-[#9BA7B4]">No time limit</span>
                </div>
                <ul className="mt-3 max-h-[280px] flex-1 space-y-2.5 overflow-y-auto pr-1 text-xs">
                  {state.notifications.map((note) => (
                    <li
                      key={note.id}
                      className="border-b border-white/[0.06] pb-2.5 last:border-b-0"
                    >
                      <div
                        className={
                          note.type === 'CAPTURE'
                            ? 'font-medium text-[#FCA5A5]'
                            : note.type === 'LEAVE'
                            ? 'font-medium text-[#FDE68A]'
                            : note.type === 'BOUNDARY_OUT'
                            ? 'font-medium text-[#FDBA74]'
                            : 'text-[#CBD5E1]'
                        }
                      >
                        {note.message}
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-[10px] text-[#6E7B8A]">
                        {formatClockTime(note.timestamp)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Host End Game Control (NO Pause feature!) */}
              {state.self.isHost && (
                <button
                  type="button"
                  onClick={() => setConfirmEnd(true)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 text-sm font-semibold text-[#FCA5A5] transition hover:bg-[#EF4444]/20"
                >
                  <OctagonX className="h-4 w-4 text-[#EF4444]" />
                  End Game Session
                </button>
              )}

              <p className="text-[11px] leading-relaxed text-[#6E7B8A]">
                Ground-level play only. No proximity alerts are triggered when the Impostor is
                nearby. Capture radius: {state.settings.captureRadiusMeters}m.
              </p>
            </aside>
          </div>
        )}

        {/* TAB 2: FULL-SCREEN INTERACTIVE MAP SCREEN */}
        {tab === 'map' && (
          <section className="flex flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-wide text-white">
                  {state.boundary.label}
                </h1>
                <p className="text-xs text-[#9BA7B4]">
                  Last ping update:{' '}
                  <span className="font-mono-tabular text-white">
                    {formatClockTime(state.pings.lastUpdatedAt)}
                  </span>
                  {' · '}
                  Interval: every {pingIntervalMin} min
                  {' · '}
                  Stay on ground level
                </p>
                <p className="mt-0.5 font-mono-tabular text-[11px] text-[#CBD5E1]">
                  {ownLocation
                    ? `Live GPS: ${ownLocation.lat.toFixed(6)}, ${ownLocation.lng.toFixed(6)} · ±${ownAccuracy}m${
                        ownInsideBoundary ? ' · Inside boundary' : ` · Outside by ${ownOutsideMeters}m`
                      }`
                    : 'Live GPS: Waiting for first fix'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={handleUpdateLiveLocation}
                    disabled={isLocating}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#38BDF8] px-3 text-xs font-semibold text-[#0B0E11] disabled:opacity-60 whitespace-nowrap"
                  >
                    <MapPinPlus className="h-3.5 w-3.5" />
                    {isLocating ? 'Locating' : 'Add Live'}
                  </button>
                )}
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 text-xs font-semibold text-[#FDE68A] whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Leave Game
                  </button>
                )}
              </div>
            </div>

            <TacticalMap
              boundary={state.boundary}
              ownLocation={ownLocation}
              pings={state.pings.markers}
              focusTarget={focusTarget}
              refreshKey={tab}
              onRequestGps={handleUpdateLiveLocation}
              className="h-[calc(100dvh-250px)] min-h-[420px]"
            />
          </section>
        )}

        {/* TAB 3: PLAYER STATUS SCREEN */}
        {tab === 'players' && (
          <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-display text-3xl font-bold tracking-wide text-white">
                  Player Status
                </h1>
                <p className="text-xs text-[#9BA7B4]">
                  {state.counts.activeNormal} active normal players · {state.counts.capturedNormal}{' '}
                  captured · {state.counts.leftNormal} left · {state.counts.outNormal} out
                </p>
              </div>
              <div className="flex items-center gap-2">
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 text-xs font-semibold text-[#FDE68A] whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Leave Game
                  </button>
                )}
                {state.self.isHost && (
                  <button
                    type="button"
                    onClick={() => setConfirmEnd(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 text-xs font-semibold text-[#FCA5A5] whitespace-nowrap"
                  >
                    <OctagonX className="h-3.5 w-3.5" />
                    End Game
                  </button>
                )}
              </div>
            </div>

            {state.self.isHost && pendingRejoins.length > 0 && (
              <div className="rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4">
                <h2 className="text-sm font-semibold text-white">Rejoin Authorization Requests</h2>
                <ul className="mt-3 space-y-2">
                  {pendingRejoins.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E11]/70 px-3.5 py-2.5"
                    >
                      <span className="text-sm text-white">
                        {p.name} <span className="text-xs text-[#9BA7B4]">(left earlier)</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onAuthorizeRejoin(p.id, false)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-[#EF4444] hover:bg-white/5"
                          aria-label={`Deny ${p.name}`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAuthorizeRejoin(p.id, true)}
                          className="flex h-9 items-center gap-1.5 rounded-lg bg-[#10B981] px-3 text-xs font-semibold text-[#0B0E11]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Allow
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#141920]">
              <ul className="divide-y divide-white/[0.06]">
                {state.players.map((p) => {
                  const meta = statusMeta(p);
                  return (
                    <li
                      key={p.id}
                      className="flex min-h-[64px] items-center justify-between gap-4 px-5 py-3"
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
                            <span className="text-[11px] text-[#10B981]">Host</span>
                          )}
                          {p.roleRevealed && p.role === 'IMPOSTOR' && (
                            <span className="text-[11px] font-medium text-[#EF4444]">
                              Impostor
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#9BA7B4]">
                          <span>
                            {p.connection === 'CONNECTED'
                              ? 'Connected'
                              : p.connection === 'RECONNECTING'
                              ? 'Reconnecting'
                              : 'Offline'}
                          </span>
                          <span>
                            ·{' '}
                            {p.lastAccuracyMeters !== null
                              ? `GPS ±${p.lastAccuracyMeters}m`
                              : 'GPS waiting'}
                          </span>
                          {p.lowBattery && (
                            <span className="text-[#F59E0B]">· Low battery</span>
                          )}
                          {p.spoofWarning && state.self.isHost && (
                            <span className="text-[#F59E0B]">· GPS jump flagged</span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-sm font-semibold ${meta.colorClass}`}>
                          {meta.label}
                        </div>
                        {p.capturedAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A]">
                            {formatClockTime(p.capturedAt)}
                          </div>
                        )}
                        {p.leftAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A]">
                            {formatClockTime(p.leftAt)}
                          </div>
                        )}
                        {p.outAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A]">
                            {formatClockTime(p.outAt)}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (60px height; stays within 15% mobile sticky cap with 52px header) */}
      <nav
        aria-label="Game views"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-white/[0.08] bg-[#0B0E11]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-[58px] grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => setTab('play')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'play' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            <Compass className="h-5 w-5" />
            <span>{isImpostor ? 'Hunt' : 'Hide'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('map')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'map' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            <MapIcon className="h-5 w-5" />
            <span>Map</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('players')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'players' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            <Users className="h-5 w-5" />
            <span>Players</span>
          </button>
        </div>
      </nav>

      {/* Leave Game Confirmation Dialog */}
      <ConfirmDialog
        open={confirmLeave}
        title="Leave this game?"
        description={
          isImpostor
            ? 'You are the Impostor. Leaving now will immediately end the match and award victory to the remaining Normal Players.'
            : 'Your status will immediately change to LEFT (not counted as captured), all players will be notified, and you cannot rejoin without Host authorization.'
        }
        confirmLabel="Leave Game"
        cancelLabel="Stay in Match"
        danger={isImpostor}
        onConfirm={() => {
          setConfirmLeave(false);
          onLeaveGame();
        }}
        onCancel={() => setConfirmLeave(false)}
      />

      {/* Host End Game Confirmation Dialog */}
      <ConfirmDialog
        open={confirmEnd}
        title="End the entire game session?"
        description="There is no pause feature. Ending the session stops active tracking for all players and immediately deletes temporary GPS location data."
        confirmLabel="End Session"
        cancelLabel="Keep Playing"
        danger
        onConfirm={() => {
          setConfirmEnd(false);
          onEndGame();
        }}
        onCancel={() => setConfirmEnd(false)}
      />
    </div>
  );
};
