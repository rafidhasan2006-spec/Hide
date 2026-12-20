import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryLow,
  Check,
  Clock3,
  Compass,
  Crosshair,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  MapPinPlus,
  MessageCircle,
  OctagonX,
  Radar,
  Send,
  Shield,
  ShieldAlert,
  Target,
  Timer,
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
  formatIntervalSeconds,
  formatTimeLimitLabel,
  haversineMeters,
  isInsideBoundary,
  type ChatMessage,
  type PlayerPublicInfo,
  type RoomStatePayload,
} from '../shared/types.ts';

type ActiveTab = 'play' | 'map' | 'players' | 'chat';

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
  chatMessages: ChatMessage[];
  onSendChatMessage: (text: string) => boolean;
  onRequestGps: () => Promise<GpsReading | null>;
  onSendLiveLocation: () => Promise<GpsReading | null>;
  onLeaveGame: () => void;
  onRequestRejoin: () => void;
  onAuthorizeRejoin: (playerId: string, approve: boolean) => void;
  onEndGame: () => void;
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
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
  chatMessages,
  onSendChatMessage,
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
  const [now, setNow] = useState(() => Date.now());
  const [chatDraft, setChatDraft] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const seenChatCountRef = useRef(0);

  useEffect(() => {
    if (state.phase !== 'ACTIVE') return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [state.phase]);

  const isNormalPlayer = state.self.role === 'NORMAL';

  // Chat is strictly a Normal-Player channel. Make sure eliminated roles never
  // stay on the chat view and track unread messages while on other tabs.
  useEffect(() => {
    if (!isNormalPlayer && tab === 'chat') {
      setTab('play');
    }
  }, [isNormalPlayer, tab]);

  useEffect(() => {
    const prev = seenChatCountRef.current;
    const count = chatMessages.length;
    if (count < prev) {
      seenChatCountRef.current = count;
      return;
    }
    if (count > prev) {
      if (tab !== 'chat' && state.phase === 'ACTIVE' && isNormalPlayer) {
        setUnreadChat((u) => u + (count - prev));
      }
    }
    seenChatCountRef.current = count;
    if (tab === 'chat') setUnreadChat(0);
  }, [chatMessages.length, tab, state.phase, isNormalPlayer]);

  useEffect(() => {
    if (tab === 'chat' && isNormalPlayer && chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [tab, chatMessages.length, isNormalPlayer]);

  const handleUpdateLiveLocation = async () => {
    const fix = await onSendLiveLocation();
    if (fix) {
      setFocusTarget({ lat: fix.lat, lng: fix.lng, zoom: 18, key: Date.now() });
    }
  };

  const isImpostor = state.self.role === 'IMPOSTOR';
  const isEliminated = state.self.status !== 'ACTIVE';
  const teamLocations = state.teamLocations ?? [];
  const pingIntervalLabel = formatIntervalSeconds(state.pings.intervalSeconds);
  const timeLimitSeconds = state.settings.timeLimitSeconds;
  const hasTimeLimit = timeLimitSeconds > 0 && state.startedAt !== null;
  const timeLimitEndsAt =
    hasTimeLimit && state.startedAt !== null
      ? state.startedAt + timeLimitSeconds * 1000
      : null;
  const msToTimeLimitEnd =
    timeLimitEndsAt !== null ? Math.max(0, timeLimitEndsAt - now) : 0;
  const timeLimitLabel = formatTimeLimitLabel(timeLimitSeconds);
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

  const pingIntervalMs = Math.max(5, state.pings.intervalSeconds) * 1000;
  const nextPingBase = state.pings.lastUpdatedAt ?? state.startedAt ?? now;
  const msToNextPing = Math.max(0, nextPingBase + pingIntervalMs - now);
  const nextPingProgress = Math.min(100, Math.max(0, 100 - (msToNextPing / pingIntervalMs) * 100));
  const ownPoint = ownLocation ? { lat: ownLocation.lat, lng: ownLocation.lng } : null;
  const canChat = isNormalPlayer && state.self.status === 'ACTIVE';

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canChat) return;
    const text = chatDraft.trim();
    if (!text) return;
    if (onSendChatMessage(text)) {
      setChatDraft('');
    }
  };

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11] pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Compact Sticky Top Bar — No countdown timer, No pause button */}
      <header className="safe-top sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E11]/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-[56px] max-w-7xl items-center justify-between gap-2 px-3 py-1.5 sm:gap-3 sm:px-6 sm:py-0">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                isImpostor
                  ? 'border-[#EF4444]/30 bg-[#EF4444]/12 text-[#EF4444]'
                  : 'border-[#10B981]/30 bg-[#10B981]/12 text-[#10B981]'
              }`}
            >
              {isImpostor ? (
                <ShieldAlert className="h-4 w-4" />
              ) : (
                <Shield className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span
                  className={`truncate font-display text-[15px] font-bold tracking-wide min-[380px]:text-base sm:text-lg ${
                    isImpostor ? 'text-[#F87171]' : 'text-[#34D399]'
                  }`}
                >
                  {isImpostor ? 'Impostor' : 'Normal Player'}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wider ${
                    isImpostor
                      ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                      : 'bg-[#10B981]/15 text-[#6EE7B7]'
                  }`}
                >
                  <span
                    className={`h-1 w-1 animate-pulse rounded-full ${
                      isImpostor ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                    }`}
                  />
                  LIVE
                </span>
              </div>
              <div className="mt-0.5 hidden items-center gap-1.5 text-[10px] font-medium tracking-wider text-[#6E7B8A] sm:flex">
                ROOM <span className="font-mono-tabular text-[#9BA7B4]">{state.roomCode}</span>
                <span>·</span>
                {isImpostor ? 'HUNT VIEW' : 'HIDE VIEW'}
              </div>
            </div>
          </div>

          {/* Desktop navigation links */}
          <nav className="hidden items-center gap-1 rounded-xl border border-white/[0.07] bg-[#141920]/80 p-1 text-xs lg:flex">
            <button
              type="button"
              onClick={() => setTab('play')}
              className={`rounded-lg px-3 py-1.5 whitespace-nowrap transition ${
                tab === 'play'
                  ? 'bg-white/10 font-semibold text-white'
                  : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              {isImpostor ? 'Hunt View' : 'Hide View'}
            </button>
            <button
              type="button"
              onClick={() => setTab('map')}
              className={`rounded-lg px-3 py-1.5 whitespace-nowrap transition ${
                tab === 'map'
                  ? 'bg-white/10 font-semibold text-white'
                  : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              Interactive Map
            </button>
            <button
              type="button"
              onClick={() => setTab('players')}
              className={`rounded-lg px-3 py-1.5 whitespace-nowrap transition ${
                tab === 'players'
                  ? 'bg-white/10 font-semibold text-white'
                  : 'text-[#9BA7B4] hover:text-white'
              }`}
            >
              Players ({state.counts.activeNormal + 1})
              {pendingRejoins.length > 0 && state.self.isHost ? (
                <span className="ml-1.5 rounded-full bg-[#F59E0B] px-1.5 py-0.5 text-[9px] font-bold text-[#0B0E11]">
                  {pendingRejoins.length}
                </span>
              ) : (
                ''
              )}
            </button>
            {isNormalPlayer && (
              <button
                type="button"
                onClick={() => setTab('chat')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 whitespace-nowrap transition ${
                  tab === 'chat'
                    ? 'bg-white/10 font-semibold text-white'
                    : 'text-[#9BA7B4] hover:text-white'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Squad Chat
                {unreadChat > 0 && (
                  <span className="rounded-full bg-[#10B981] px-1.5 py-0.5 text-[9px] font-bold text-[#0B0E11]">
                    {unreadChat > 9 ? '9+' : unreadChat}
                  </span>
                )}
              </button>
            )}
          </nav>

          {/* Quiet live telemetry (GPS accuracy, battery, connection) */}
          <div className="flex shrink-0 items-center gap-1 font-mono-tabular text-[10px] text-[#9BA7B4] sm:gap-1.5 sm:text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 sm:px-2 ${
                ownLocation && accuracyQuality
                  ? 'border-white/10 bg-[#141920] text-[#E6EDF3]'
                  : 'border-[#F59E0B]/25 bg-[#F59E0B]/10 text-[#F59E0B]'
              }`}
              title={accuracyQuality ? `GPS quality: ${accuracyQuality.label}` : 'Waiting for GPS'}
            >
              <Crosshair className="h-3 w-3" />
              {ownLocation ? `±${Math.round(ownLocation.accuracy)}m` : 'No GPS'}
            </span>
            {batteryLevel !== null && (
              <span
                className={`hidden items-center gap-1 rounded-lg border border-white/10 bg-[#141920] px-2 py-1 sm:inline-flex ${
                  lowBattery ? 'text-[#F59E0B]' : ''
                }`}
              >
                {lowBattery && <BatteryLow className="h-3.5 w-3.5" />}
                {batteryLevel}%
              </span>
            )}
            <span
              className={`inline-flex h-[28px] w-[28px] items-center justify-center rounded-lg border ${
                socketStatus === 'connected'
                  ? 'border-[#10B981]/25 bg-[#10B981]/10 text-[#10B981]'
                  : 'border-[#F59E0B]/25 bg-[#F59E0B]/10 text-[#F59E0B]'
              }`}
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
      <div className="mx-auto w-full max-w-7xl space-y-2 px-3 pt-3 empty:hidden sm:px-6">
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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/12 bg-[#141920] px-3 py-2.5 text-xs text-[#CBD5E1] sm:px-4">
            <span className="min-w-0 flex-1 basis-[180px]">
              {gpsError || 'GPS permission is required during active play.'}
            </span>
            <button
              type="button"
              onClick={onRequestGps}
              className="min-h-[40px] shrink-0 rounded-lg bg-[#38BDF8]/15 px-3 font-medium text-[#38BDF8] whitespace-nowrap"
            >
              Retry GPS
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-3 py-4 sm:gap-5 sm:px-6">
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
            <section className="flex min-w-0 flex-col gap-4 lg:col-span-8">
              <div
                className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${
                  isImpostor
                    ? 'border-[#EF4444]/25 bg-gradient-to-br from-[#EF4444]/[0.13] via-[#141920] to-[#141920]'
                    : 'border-[#10B981]/25 bg-gradient-to-br from-[#10B981]/[0.12] via-[#141920] to-[#141920]'
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full border-[18px] ${
                    isImpostor ? 'border-[#EF4444]/10' : 'border-[#10B981]/10'
                  }`}
                />
                <div className="relative flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-[#9BA7B4]">
                      <Target
                        className={`h-3 w-3 ${
                          isImpostor ? 'text-[#EF4444]' : 'text-[#10B981]'
                        }`}
                      />
                      YOUR OBJECTIVE
                    </div>
                    <h1 className="mt-1.5 font-display text-xl font-bold tracking-wide text-white sm:text-3xl">
                      {isImpostor ? 'Track active targets' : 'Stay hidden on ground level'}
                    </h1>
                    <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#9BA7B4]">
                      {isImpostor
                        ? `Your red marker shows your own live position. Normal Player positions refresh every ${pingIntervalLabel} — captures verify within ${state.settings.captureRadiusMeters}m at GPS accuracy ±${state.settings.maxCaptureAccuracyMeters}m or better.`
                        : `You and fellow Normal Players appear as live green markers all the time. The Impostor's approximate position refreshes every ${pingIntervalLabel}. Stay inside ${state.boundary.label} and keep moving between pings.`}
                    </p>
                  </div>

                  {state.self.status === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => setConfirmLeave(true)}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 text-xs font-semibold text-[#FDE68A] transition hover:bg-[#F59E0B]/20 whitespace-nowrap"
                    >
                      <LogOut className="h-4 w-4 text-[#F59E0B]" />
                      Leave Game
                    </button>
                  )}
                </div>

                <div
                  className={`relative mt-4 grid grid-cols-2 gap-2 sm:gap-2.5 ${
                    hasTimeLimit ? 'sm:grid-cols-3 xl:grid-cols-5' : 'sm:grid-cols-4'
                  }`}
                >
                  <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11]/65 px-2.5 py-2.5 sm:px-3">
                    <div className="flex items-center gap-1 text-[10px] font-medium tracking-wider text-[#9BA7B4]">
                      <Radar className="h-3 w-3" /> NEXT INTEL
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xl font-semibold text-white">
                      {formatCountdown(msToNextPing)}
                    </div>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${
                          isImpostor ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                        }`}
                        style={{ width: `${nextPingProgress}%` }}
                      />
                    </div>
                  </div>

                  {hasTimeLimit && (
                    <div className="rounded-xl border border-[#F59E0B]/20 bg-[#0B0E11]/65 px-2.5 py-2.5 sm:px-3">
                      <div className="flex items-center gap-1 text-[10px] font-medium tracking-wider text-[#9BA7B4]">
                        <Timer className="h-3 w-3 text-[#F59E0B]" /> TIME LEFT
                      </div>
                      <div
                        className={`mt-0.5 font-mono-tabular text-xl font-semibold ${
                          msToTimeLimitEnd <= 60000 ? 'text-[#F59E0B]' : 'text-white'
                        }`}
                      >
                        {formatCountdown(msToTimeLimitEnd)}
                      </div>
                      <div className="mt-1 text-[10px] text-[#6E7B8A]">
                        Limit {timeLimitLabel}
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11]/65 px-2.5 py-2.5 sm:px-3">
                    <div className="flex items-center gap-1 text-[10px] font-medium tracking-wider text-[#9BA7B4]">
                      <Clock3 className="h-3 w-3" /> LAST PING
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xl font-semibold text-white">
                      {state.pings.lastUpdatedAt !== null
                        ? formatClockTime(state.pings.lastUpdatedAt)
                        : '—'}
                    </div>
                    <div className="mt-1 text-[10px] text-[#6E7B8A]">
                      Every {pingIntervalLabel}
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11]/65 px-2.5 py-2.5 sm:px-3">
                    <div className="flex items-center gap-1 text-[10px] font-medium tracking-wider text-[#9BA7B4]">
                      <Crosshair className="h-3 w-3" /> GPS SIGNAL
                    </div>
                    <div
                      className={`mt-0.5 font-mono-tabular text-xl font-semibold ${
                        ownAccuracy !== null && accuracyQuality
                          ? 'text-white'
                          : 'text-[#F59E0B]'
                      }`}
                    >
                      {ownLocation && accuracyQuality ? `±${ownAccuracy}m` : 'Waiting'}
                    </div>
                    <div
                      className={`mt-1 text-[10px] ${
                        accuracyQuality ? accuracyQuality.colorClass : 'text-[#6E7B8A]'
                      }`}
                    >
                      {accuracyQuality ? `${accuracyQuality.label} accuracy` : 'No fix yet'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11]/65 px-2.5 py-2.5 sm:px-3">
                    <div className="flex items-center gap-1 text-[10px] font-medium tracking-wider text-[#9BA7B4]">
                      <MapPin className="h-3 w-3" /> BOUNDARY
                    </div>
                    <div
                      className={`mt-0.5 truncate text-sm font-semibold leading-7 ${
                        ownInsideBoundary === null
                          ? 'text-[#9BA7B4]'
                          : ownInsideBoundary
                          ? 'text-[#10B981]'
                          : 'text-[#EF4444]'
                      }`}
                    >
                      {ownInsideBoundary === null
                        ? 'No fix yet'
                        : ownInsideBoundary
                        ? 'Inside safe zone'
                        : `Outside by ${ownOutsideMeters}m`}
                    </div>
                    <div className="mt-1 truncate text-[10px] text-[#6E7B8A]">
                      {state.boundary.label}
                    </div>
                  </div>
                </div>
              </div>

              <TacticalMap
                boundary={state.boundary}
                ownLocation={ownLocation}
                pings={state.pings.markers}
                viewerRole={state.self.role}
                allyLocations={teamLocations}
                focusTarget={focusTarget}
                refreshKey={tab}
                onRequestGps={handleUpdateLiveLocation}
                className="h-[300px] min-[380px]:h-[340px] sm:h-[440px] lg:h-[490px]"
              />

              {/* Live Location Data & One-Tap Refresh */}
              {state.self.status === 'ACTIVE' && (
                <div className="rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white">
                        <span className="relative flex h-2 w-2">
                          <span
                            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${
                              isImpostor ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                            }`}
                          />
                          <span
                            className={`relative inline-flex h-2 w-2 rounded-full ${
                              isImpostor ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                            }`}
                          />
                        </span>
                        Your live location
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold tracking-wider ${
                            isImpostor
                              ? 'border-[#EF4444]/25 bg-[#EF4444]/10 text-[#F87171]'
                              : 'border-[#10B981]/25 bg-[#10B981]/10 text-[#10B981]'
                          }`}
                        >
                          STREAMING
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] text-[#6E7B8A]">
                        Sent to the server every 2 seconds while the match is active
                      </p>
                      {isImpostor ? (
                        <p className="mt-1 text-[10px] leading-relaxed text-[#9BA7B4]">
                          Your own marker is red on the map. Normal Player positions stay hidden
                          until each scheduled target ping.
                        </p>
                      ) : (
                        <p className="mt-1 text-[10px] leading-relaxed text-[#9BA7B4]">
                          Green markers show you and your Normal teammates live on the map all the
                          time — the Impostor cannot see them.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleUpdateLiveLocation}
                      disabled={isLocating}
                      className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#38BDF8] px-3.5 text-xs font-semibold text-[#0B0E11] hover:bg-[#56C9FA] disabled:opacity-60 whitespace-nowrap sm:w-auto"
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

                  {!isImpostor && state.self.status === 'ACTIVE' && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[10px] font-medium tracking-wider text-[#6E7B8A] uppercase">
                        Normal team live
                      </span>
                      {teamLocations.length === 0 ? (
                        <span className="text-[11px] text-[#9BA7B4]">
                          No active teammate fix yet
                        </span>
                      ) : (
                        teamLocations.map((mate) => (
                          <span
                            key={mate.playerId}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/25 bg-[#10B981]/10 px-2 py-1 text-[10px] font-medium text-[#6EE7B7]"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                            {mate.playerName}
                          </span>
                        ))
                      )}
                    </div>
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
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0E11]">
                      <Radar
                        className={`h-4 w-4 ${
                          isImpostor ? 'text-[#EF4444]' : 'text-[#10B981]'
                        }`}
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        {isImpostor ? 'Latest scheduled target pings' : 'Latest Impostor ping'}
                      </div>
                      <div className="text-[10px] leading-relaxed text-[#6E7B8A]">
                        Refreshes every {pingIntervalLabel} · no live tracking between pings
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 font-mono-tabular text-[10px] text-[#9BA7B4]">
                    {state.pings.markers.length} visible
                  </span>
                </div>
                {state.pings.markers.length === 0 ? (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-dashed border-white/10 bg-[#0B0E11]/50 px-3.5 py-3">
                    <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#6E7B8A]" />
                    <p className="text-xs leading-relaxed text-[#9BA7B4]">
                      {state.pings.lastUpdatedAt === null
                        ? isImpostor
                          ? `First approximate location snapshot arrives ${pingIntervalLabel} after game start. No live tracking between intervals.`
                          : `The Impostor's approximate position is revealed strictly every ${pingIntervalLabel} after game start.`
                        : 'No active player positions were recorded during the last scheduled update.'}
                    </p>
                  </div>
                ) : (
                  <ul className="mt-3 space-y-2 text-xs">
                    {state.pings.markers.map((marker) => {
                      const distanceMeters = ownPoint
                        ? haversineMeters(ownPoint, { lat: marker.lat, lng: marker.lng })
                        : null;
                      const initial = marker.playerName.trim().charAt(0).toUpperCase() || '?';
                      return (
                        <li
                          key={marker.playerId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                                marker.roleHint === 'IMPOSTOR'
                                  ? 'bg-[#EF4444]/15 text-[#F87171]'
                                  : 'bg-[#10B981]/15 text-[#34D399]'
                              }`}
                            >
                              {initial}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-white">
                                  {marker.playerName}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wider ${
                                    marker.roleHint === 'IMPOSTOR'
                                      ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                      : 'bg-[#10B981]/15 text-[#6EE7B7]'
                                  }`}
                                >
                                  {marker.roleHint === 'IMPOSTOR' ? 'IMPOSTOR' : 'TARGET'}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-[10px] text-[#9BA7B4]">
                                <span>±{Math.round(marker.approximateRadiusMeters)}m approx.</span>
                                <span>{formatClockTime(marker.timestamp)}</span>
                                {distanceMeters !== null && (
                                  <span className="text-[#38BDF8]">
                                    ~{Math.max(10, Math.round(distanceMeters / 10) * 10)}m from you
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setFocusTarget({
                                lat: marker.lat,
                                lng: marker.lng,
                                zoom: 17,
                                key: Date.now(),
                              });
                              setTab('map');
                            }}
                            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#141920] px-2.5 text-[11px] font-medium text-[#E6EDF3] transition hover:border-[#38BDF8]/40 hover:text-white whitespace-nowrap"
                          >
                            <Crosshair className="h-3 w-3 text-[#38BDF8]" />
                            Locate
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>

            {/* Right Status Panel */}
            <aside className="flex min-w-0 flex-col gap-4 lg:col-span-4">
              {/* Live Player Counters */}
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Activity className="h-4 w-4 text-[#9BA7B4]" />
                    Field status
                  </h2>
                  <span className="inline-flex items-center gap-1.5 text-[10px] text-[#6E7B8A]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" /> Live
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 p-3">
                    <div className="flex items-center justify-between text-[10px] text-[#9BA7B4]">
                      Active Hiders
                      <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#10B981]">
                      {state.counts.activeNormal}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 p-3">
                    <div className="flex items-center justify-between text-[10px] text-[#9BA7B4]">
                      Captured
                      <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#EF4444]">
                      {state.counts.capturedNormal}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 p-3">
                    <div className="flex items-center justify-between text-[10px] text-[#9BA7B4]">
                      Left Game
                      <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#F59E0B]">
                      {state.counts.leftNormal}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 p-3">
                    <div className="flex items-center justify-between text-[10px] text-[#9BA7B4]">
                      Out (Boundary)
                      <span className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1]" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#CBD5E1]">
                      {state.counts.outNormal}
                    </div>
                  </div>
                </div>
              </div>

              {/* Event Log (Captures, Leaves, Boundary Out, Connections) */}
              <div className="flex flex-1 flex-col rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Activity className="h-4 w-4 text-[#9BA7B4]" />
                    Match updates
                  </h2>
                  <span className="rounded-full border border-white/10 px-2 py-0.5 font-mono-tabular text-[10px] text-[#9BA7B4]">
                    {state.notifications.length}
                  </span>
                </div>
                {state.notifications.length === 0 ? (
                  <div className="mt-3 flex flex-1 items-center justify-center rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                    <p className="text-xs leading-relaxed text-[#6E7B8A]">
                      No match updates yet.
                      <br />
                      Captures, leaves and boundary alerts appear here.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-3 max-h-[280px] flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
                    {state.notifications.map((note) => (
                      <li
                        key={note.id}
                        className={`rounded-lg border-l-2 bg-[#0B0E11]/40 px-3 py-2 ${
                          note.type === 'CAPTURE'
                            ? 'border-[#EF4444]'
                            : note.type === 'LEAVE'
                            ? 'border-[#F59E0B]'
                            : note.type === 'BOUNDARY_OUT'
                            ? 'border-[#FDBA74]'
                            : 'border-white/15'
                        }`}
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
                )}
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-[#10B981]/25 bg-[#10B981]/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#10B981]">
                    LIVE MAP
                  </span>
                  <span className="rounded-md border border-white/10 bg-[#0B0E11] px-1.5 py-0.5 font-mono-tabular text-[9px] text-[#9BA7B4]">
                    {state.roomCode}
                  </span>
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-wide text-white">
                  {state.boundary.label}
                </h1>
                <p className="mt-1 text-xs text-[#9BA7B4]">
                  Last ping update:{' '}
                  <span className="font-mono-tabular text-white">
                    {formatClockTime(state.pings.lastUpdatedAt)}
                  </span>
                  {' · '}
                  Interval: every {pingIntervalLabel}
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
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={handleUpdateLiveLocation}
                    disabled={isLocating}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#38BDF8] px-3 text-xs font-semibold text-[#0B0E11] disabled:opacity-60 whitespace-nowrap sm:flex-none"
                  >
                    <MapPinPlus className="h-3.5 w-3.5" />
                    {isLocating ? 'Locating' : 'Add Live'}
                  </button>
                )}
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 text-xs font-semibold text-[#FDE68A] whitespace-nowrap sm:flex-none"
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
              viewerRole={state.self.role}
              allyLocations={teamLocations}
              focusTarget={focusTarget}
              refreshKey={tab}
              onRequestGps={handleUpdateLiveLocation}
              className="h-[calc(100dvh-310px)] min-h-[340px] sm:h-[calc(100dvh-250px)] sm:min-h-[420px]"
            />
          </section>
        )}

        {/* TAB 3: PLAYER STATUS SCREEN */}
        {tab === 'players' && (
          <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-[#6E7B8A]">
                  <Users className="h-3 w-3 text-[#38BDF8]" /> SQUAD STATUS
                </div>
                <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:text-3xl">
                  Player Status
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
                  <span className="rounded-full border border-[#10B981]/25 bg-[#10B981]/10 px-2 py-0.5 text-[#6EE7B7]">
                    {state.counts.activeNormal} active
                  </span>
                  <span className="rounded-full border border-[#EF4444]/25 bg-[#EF4444]/10 px-2 py-0.5 text-[#FCA5A5]">
                    {state.counts.capturedNormal} captured
                  </span>
                  <span className="rounded-full border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-2 py-0.5 text-[#FDE68A]">
                    {state.counts.leftNormal} left
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[#CBD5E1]">
                    {state.counts.outNormal} out
                  </span>
                </div>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {state.self.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 text-xs font-semibold text-[#FDE68A] whitespace-nowrap sm:flex-none"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Leave Game
                  </button>
                )}
                {state.self.isHost && (
                  <button
                    type="button"
                    onClick={() => setConfirmEnd(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 text-xs font-semibold text-[#FCA5A5] whitespace-nowrap sm:flex-none"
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
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B0E11]/70 px-3.5 py-2.5"
                    >
                      <span className="min-w-0 text-sm text-white">
                        {p.name} <span className="text-xs text-[#9BA7B4]">(left earlier)</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onAuthorizeRejoin(p.id, false)}
                          className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-[#EF4444] hover:bg-white/5"
                          aria-label={`Deny ${p.name}`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAuthorizeRejoin(p.id, true)}
                          className="flex h-10 items-center gap-1.5 rounded-lg bg-[#10B981] px-3 text-xs font-semibold text-[#0B0E11]"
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
                      className="flex flex-col items-stretch gap-2.5 px-3.5 py-3 sm:min-h-[68px] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            p.roleRevealed && p.role === 'IMPOSTOR'
                              ? 'bg-[#EF4444]/15 text-[#F87171]'
                              : p.id === state.self.id
                              ? 'bg-[#10B981]/15 text-[#34D399]'
                              : 'bg-[#38BDF8]/12 text-[#7DD3FC]'
                          }`}
                        >
                          {(p.name || '?').trim().charAt(0).toUpperCase()}
                          <span
                            className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-[#141920] ${
                              p.connection === 'CONNECTED'
                                ? 'bg-[#10B981]'
                                : p.connection === 'RECONNECTING'
                                ? 'bg-[#F59E0B]'
                                : 'bg-[#6E7B8A]'
                            }`}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-white">
                              {p.name}
                            </span>
                            {p.id === state.self.id && (
                              <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-medium text-[#9BA7B4]">
                                YOU
                              </span>
                            )}
                            {p.isHost && (
                              <span className="rounded-full bg-[#10B981]/12 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#10B981]">
                                HOST
                              </span>
                            )}
                            {p.roleRevealed && p.role === 'IMPOSTOR' && (
                              <span className="rounded-full bg-[#EF4444]/15 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#FCA5A5]">
                                IMPOSTOR
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9BA7B4]">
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
                      </div>

                      <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end sm:gap-0">
                        <div
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.colorClass} ${
                            p.status === 'ACTIVE'
                              ? 'border-[#10B981]/25 bg-[#10B981]/10'
                              : p.status === 'CAPTURED'
                              ? 'border-[#EF4444]/25 bg-[#EF4444]/10'
                              : p.status === 'LEFT'
                              ? 'border-[#F59E0B]/25 bg-[#F59E0B]/10'
                              : 'border-white/10 bg-white/[0.04]'
                          }`}
                        >
                          {meta.label}
                        </div>
                        {p.capturedAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A] sm:mt-1">
                            {formatClockTime(p.capturedAt)}
                          </div>
                        )}
                        {p.leftAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A] sm:mt-1">
                            {formatClockTime(p.leftAt)}
                          </div>
                        )}
                        {p.outAt && (
                          <div className="font-mono-tabular text-[10px] text-[#6E7B8A] sm:mt-1">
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

        {/* TAB 4: PRIVATE NORMAL-PLAYER SQUAD CHAT */}
        {tab === 'chat' && isNormalPlayer && (
          <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-[#6E7B8A]">
                  <Lock className="h-3 w-3 text-[#10B981]" /> NORMAL PLAYERS ONLY
                </div>
                <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:text-3xl">
                  Squad Chat
                </h1>
                <p className="mt-1 text-xs text-[#9BA7B4]">
                  Private team channel — coordinate with fellow hiders. The Impostor cannot see
                  these messages.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/25 bg-[#10B981]/10 px-2.5 py-1 text-[10px] font-medium text-[#6EE7B7]">
                <Shield className="h-3 w-3" />
                {state.counts.activeNormal} active hider{state.counts.activeNormal === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141920]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-3 sm:px-4">
                <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-white">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#10B981]/25 bg-[#10B981]/10">
                    <MessageCircle className="h-3.5 w-3.5 text-[#10B981]" />
                  </span>
                  Team channel
                  <span className="rounded-full border border-white/10 px-1.5 py-0.5 font-mono-tabular text-[9px] text-[#9BA7B4]">
                    {state.roomCode}
                  </span>
                </span>
                <span className="font-mono-tabular text-[10px] text-[#6E7B8A]">
                  {chatMessages.length} message{chatMessages.length === 1 ? '' : 's'}
                </span>
              </div>

              <div
                ref={chatListRef}
                className="max-h-[48dvh] min-h-[220px] flex-1 space-y-3 overflow-y-auto px-3.5 py-4 sm:max-h-[52vh] sm:min-h-[280px] sm:px-4"
              >
                {chatMessages.length === 0 ? (
                  <div className="flex h-full min-h-[200px] flex-col items-center justify-center px-4 text-center sm:min-h-[240px]">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#10B981]/25 bg-[#10B981]/10">
                      <MessageCircle className="h-5 w-5 text-[#10B981]" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-[#CBD5E1]">No messages yet</p>
                    <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#6E7B8A]">
                      Say hi or share a plan. Only Normal Players in this match can read this
                      channel — the Impostor stays in the dark.
                    </p>
                  </div>
                ) : (
                  chatMessages.map((message) => {
                    const mine = message.playerId === state.self.id;
                    const initial =
                      (message.playerName || '?').trim().charAt(0).toUpperCase() || '?';
                    return (
                      <div
                        key={message.id}
                        className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                      >
                        {!mine && (
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#10B981]/15 text-[10px] font-semibold text-[#34D399]">
                            {initial}
                          </span>
                        )}
                        <div
                          className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 sm:max-w-[70%] ${
                            mine
                              ? 'rounded-br-md bg-[#10B981] text-[#062E22]'
                              : 'rounded-bl-md border border-white/[0.07] bg-[#0B0E11] text-[#E6EDF3]'
                          }`}
                        >
                          {!mine && (
                            <div className="mb-0.5 text-[10px] font-semibold text-[#6EE7B7]">
                              {message.playerName}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                            {message.text}
                          </p>
                          <div
                            className={`mt-1 text-right font-mono-tabular text-[9px] ${
                              mine ? 'text-[#062E22]/60' : 'text-[#6E7B8A]'
                            }`}
                          >
                            {formatClockTime(message.timestamp)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="border-t border-white/[0.07] bg-[#0B0E11]/60 p-3"
              >
                {canChat ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input
                        id="squad-chat-input"
                        type="text"
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        maxLength={280}
                        placeholder="Message your team…"
                        autoComplete="off"
                        enterKeyHint="send"
                        aria-label="Message Normal Players team chat"
                        className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-white/12 bg-[#0B0E11] px-3.5 text-base text-white placeholder-[#5C6875] focus:border-[#10B981] focus:outline-none sm:text-sm"
                      />
                      <button
                        type="submit"
                        disabled={!chatDraft.trim()}
                        className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-4 text-sm font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Send className="h-4 w-4" />
                        Send
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-[#6E7B8A]">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-2.5 w-2.5" /> Hidden from the Impostor
                      </span>
                      <span className="font-mono-tabular">{280 - chatDraft.length} left</span>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-[#0B0E11] px-3 py-3 text-center text-[11px] text-[#9BA7B4]">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#6E7B8A]" />
                    <span>
                      Chat is read-only for you
                      {state.self.status === 'CAPTURED'
                        ? ' — you were captured.'
                        : state.self.status === 'OUT'
                        ? ' — you were eliminated outside the boundary.'
                        : state.self.status === 'LEFT'
                        ? ' — you left the match.'
                        : '.'}
                    </span>
                  </div>
                )}
              </form>
            </div>

            <p className="text-[11px] leading-relaxed text-[#6E7B8A]">
              Team chat is live-only for this match and is cleared automatically when the game
              ends. Keep it respectful and do not share personal information.
            </p>
          </section>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (60px height; stays within 15% mobile sticky cap with 52px header) */}
      <nav
        aria-label="Game views"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-white/[0.08] bg-[#0B0E11]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div
          className={`grid h-[58px] items-center ${
            isNormalPlayer ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setTab('play')}
            className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'play' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            {tab === 'play' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-b-full bg-[#10B981]" />
            )}
            <Compass className="h-5 w-5" />
            <span>{isImpostor ? 'Hunt' : 'Hide'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('map')}
            className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'map' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            {tab === 'map' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-b-full bg-[#10B981]" />
            )}
            <MapIcon className="h-5 w-5" />
            <span>Map</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('players')}
            className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              tab === 'players' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
            }`}
          >
            {tab === 'players' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-b-full bg-[#10B981]" />
            )}
            <span className="relative">
              <Users className="h-5 w-5" />
              {pendingRejoins.length > 0 && state.self.isHost && (
                <span className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F59E0B] px-1 text-[9px] font-bold text-[#0B0E11]">
                  {pendingRejoins.length}
                </span>
              )}
            </span>
            <span>Players</span>
          </button>
          {isNormalPlayer && (
            <button
              type="button"
              onClick={() => setTab('chat')}
              className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                tab === 'chat' ? 'text-[#10B981]' : 'text-[#9BA7B4]'
              }`}
            >
              {tab === 'chat' && (
                <span className="absolute top-0 h-0.5 w-10 rounded-b-full bg-[#10B981]" />
              )}
              <span className="relative">
                <MessageCircle className="h-5 w-5" />
                {unreadChat > 0 && tab !== 'chat' && (
                  <span className="absolute -top-1 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#10B981] px-1 font-mono-tabular text-[9px] font-bold text-[#0B0E11]">
                    {unreadChat > 9 ? '9+' : unreadChat}
                  </span>
                )}
              </span>
              <span>Chat</span>
            </button>
          )}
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
