import React, { useEffect, useState } from 'react';
import {
  BatteryLow,
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  MapPinPlus,
  Play,
  Radar,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { TacticalMap, type MapFocusTarget } from '../components/TacticalMap.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { GpsReading } from '../lib/useDeviceTelemetry.ts';
import {
  formatIntervalSeconds,
  formatTimeLimitLabel,
  type GameBoundary,
  type GameSettings,
  type RoomStatePayload,
} from '../shared/types.ts';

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
  const [shared, setShared] = useState(false);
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

  const handleShare = async () => {
    if (!inviteUrl) return;
    const shareData = {
      title: 'Sector Zero — Join my match',
      text: `Join my Sector Zero hide & seek match. Room code: ${state.roomCode}`,
      url: inviteUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        setShared(true);
        window.setTimeout(() => setShared(false), 1800);
        return;
      }
    } catch {
      // User cancelled or sharing is unavailable; fall back to copying.
    }
    await copyInviteLink();
  };

  const gpsReadyCount = state.players.filter((p) => p.gpsReady).length;
  const connectedCount = state.players.filter((p) => p.connection === 'CONNECTED').length;
  const enoughPlayers = state.players.length >= 2;
  const safetyConfirmed = state.settings.groundLevelSafetyConfirmed;
  const canStart = state.self.isHost && enoughPlayers && safetyConfirmed;
  const captureRadius = state.settings.captureRadiusMeters;
  const impostorPingLabel = formatIntervalSeconds(state.settings.impostorPingIntervalSeconds);
  const normalPingLabel = formatIntervalSeconds(state.settings.normalPingIntervalSeconds);
  const timeLimitLabel = formatTimeLimitLabel(state.settings.timeLimitSeconds);
  const hasTimeLimit = state.settings.timeLimitSeconds > 0;

  const checklist = [
    {
      label: `At least 2 players joined`,
      detail: `${state.players.length} of 2 minimum`,
      done: enoughPlayers,
    },
    {
      label: 'Ground-level safety confirmed',
      detail: safetyConfirmed ? 'Area cleared for play' : 'Host must confirm',
      done: safetyConfirmed,
    },
    {
      label: 'GPS readiness',
      detail: `${gpsReadyCount} of ${state.players.length} ready`,
      done: state.players.length > 0 && gpsReadyCount === state.players.length,
    },
  ];

  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-[#0B0E11]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[320px] bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.12),transparent_65%)]"
      />

      <header className="safe-top relative z-30 border-b border-white/[0.07] bg-[#0B0E11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 sm:h-9 sm:w-9">
              <Radar className="h-4 w-4 text-[#10B981] sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-base font-bold tracking-wide text-white sm:text-lg">
                Match Lobby
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.16em] text-[#6E7B8A]">
                ROOM <span className="font-mono-tabular text-[#10B981]">{state.roomCode}</span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-[#141920] px-2.5 py-1 text-[11px] text-[#9BA7B4] sm:inline-flex">
              <Users className="h-3 w-3" />
              {state.players.length}/24
            </span>
            {state.self.isHost ? (
              <button
                type="button"
                onClick={() => setConfirmEnd(true)}
                className="min-h-[44px] rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-[#FCA5A5] transition hover:bg-[#EF4444]/10 whitespace-nowrap sm:px-3 sm:text-xs"
              >
                Close Room
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeaveLobbyLocal}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-[#9BA7B4] transition hover:text-white whitespace-nowrap sm:px-3 sm:text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                Exit Lobby
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="safe-bottom relative z-10 mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 px-4 py-4 sm:gap-5 sm:px-8 sm:py-7 lg:grid-cols-12">
        <section className="flex flex-col gap-4 lg:col-span-5">
          <div className="relative overflow-hidden rounded-2xl border border-[#10B981]/25 bg-gradient-to-br from-[#10B981]/14 via-[#141920] to-[#141920] p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full border-[14px] border-[#10B981]/10"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold tracking-[0.18em] text-[#6EE7B7]">
                INVITE YOUR SQUAD
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B0E11]/50 px-2 py-1 text-[10px] text-[#9BA7B4]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
                {connectedCount} online
              </span>
            </div>

            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div
                className="flex w-full min-w-0 gap-1.5 sm:w-auto"
                aria-label={`Room code ${state.roomCode}`}
              >
                {state.roomCode.split('').map((char, index) => (
                  <span
                    key={`${char}-${index}`}
                    className="flex h-12 min-w-0 flex-1 items-center justify-center rounded-lg border border-white/12 bg-[#0B0E11]/80 font-mono-tabular text-xl font-semibold text-white sm:h-12 sm:w-10 sm:flex-none sm:text-2xl"
                  >
                    {char}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#0B0E11]/60 px-3.5 text-xs font-medium text-white transition hover:bg-white/5 whitespace-nowrap sm:w-auto"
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
              <div className="mt-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E11]/70 px-3 py-2">
                  <span className="min-w-0 flex-1 basis-[140px] truncate font-mono-tabular text-[11px] text-[#10B981]">
                    {inviteUrl}
                  </span>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleShare}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 px-3 text-[11px] font-medium text-white transition hover:bg-white/5 whitespace-nowrap"
                    >
                      {shared ? (
                        <>
                          <Check className="h-3 w-3 text-[#10B981]" />
                          Shared
                        </>
                      ) : (
                        <>
                          <Share2 className="h-3 w-3 text-[#9BA7B4]" />
                          Share
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={copyInviteLink}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 px-3 text-[11px] font-medium text-white transition hover:bg-white/5 whitespace-nowrap"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3 w-3 text-[#10B981]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3 w-3 text-[#9BA7B4]" />
                          Link
                        </>
                      )}
                    </button>
                  </div>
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

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Users className="h-4 w-4 text-[#9BA7B4]" />
                Squad
              </h2>
              <span className="rounded-full border border-white/10 px-2.5 py-0.5 font-mono-tabular text-[11px] text-[#9BA7B4]">
                {state.players.length} joined
              </span>
            </div>

            <ul className="mt-3 space-y-2">
              {state.players.map((p) => {
                const initial = (p.name || '?').trim().charAt(0).toUpperCase();
                return (
                  <li
                    key={p.id}
                    className="flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0B0E11]/60 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                          p.isHost
                            ? 'bg-[#10B981]/15 text-[#10B981]'
                            : 'bg-[#38BDF8]/12 text-[#7DD3FC]'
                        }`}
                      >
                        {initial}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-white">{p.name}</span>
                          {p.id === state.self.id && (
                            <span className="text-[10px] text-[#6E7B8A]">(You)</span>
                          )}
                          {p.isHost && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#10B981]/12 px-1.5 py-0.5 text-[9px] font-semibold text-[#10B981]">
                              <Crown className="h-2.5 w-2.5" /> HOST
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                          <span
                            className={
                              p.gpsReady ? 'text-[#10B981]' : 'text-[#F59E0B]'
                            }
                          >
                            {p.gpsReady
                              ? `GPS ready${
                                  p.lastAccuracyMeters ? ` · ±${p.lastAccuracyMeters}m` : ''
                                }`
                              : 'GPS pending'}
                          </span>
                          {p.lowBattery && (
                            <span className="inline-flex items-center gap-0.5 text-[#F59E0B]">
                              · <BatteryLow className="h-3 w-3" /> Low
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                      {p.connection === 'CONNECTED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/10 px-2 py-1 text-[#10B981]">
                          <Wifi className="h-3 w-3" />
                          Online
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F59E0B]/10 px-2 py-1 text-[#F59E0B]">
                          <WifiOff className="h-3 w-3" />
                          {p.connection === 'RECONNECTING' ? 'Reconnecting' : 'Offline'}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}

              {!enoughPlayers && (
                <li className="flex min-h-[58px] items-center gap-3 rounded-xl border border-dashed border-white/12 px-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-white/15 text-[#6E7B8A]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-xs font-medium text-[#CBD5E1]">
                      Waiting for {2 - state.players.length} more player
                      {2 - state.players.length === 1 ? '' : 's'}…
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#6E7B8A]">
                      Share the room code or invite link above.
                    </div>
                  </div>
                </li>
              )}
            </ul>
          </div>

          {lastError && (
            <div className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {lastError}
            </div>
          )}

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="shrink-0 text-sm font-semibold text-white">Launch checklist</h2>
              <span className="text-right text-[10px] font-medium leading-tight tracking-[0.12em] text-[#6E7B8A]">
                {hasTimeLimit ? `LIMIT ${timeLimitLabel.toUpperCase()}` : 'NO TIME LIMIT'} · NO
                PAUSE
              </span>
            </div>

            <ul className="mt-3 space-y-2">
              {checklist.map((item) => (
                <li key={item.label} className="flex items-center gap-3">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                      item.done
                        ? 'border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]'
                        : 'border-white/12 bg-[#0B0E11] text-[#6E7B8A]'
                    }`}
                  >
                    {item.done ? <Check className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-medium ${
                        item.done ? 'text-white' : 'text-[#CBD5E1]'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="text-[10px] text-[#6E7B8A]">{item.detail}</div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 border-t border-white/[0.07] pt-4">
              {state.self.isHost ? (
                <div className="space-y-2.5">
                  {!safetyConfirmed && onUpdateSettings && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ groundLevelSafetyConfirmed: true })}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 text-xs font-semibold text-[#FDE68A] transition hover:bg-[#F59E0B]/20"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      Confirm Ground-Level Safety Rules
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStartGame}
                    disabled={!canStart}
                    className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    Start Game
                  </button>
                  <p className="text-center text-[11px] leading-relaxed text-[#9BA7B4]">
                    {!enoughPlayers
                      ? `Waiting for ${2 - state.players.length} more player${
                          2 - state.players.length === 1 ? '' : 's'
                        } before launch.`
                      : !safetyConfirmed
                      ? 'Confirm the ground-level safety rules to unlock launch.'
                      : `Ready with ${state.players.length} players. One random Impostor will be assigned.`}
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0B0E11]/70 px-3.5 py-3">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-60" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                  </span>
                  <div>
                    <div className="text-xs font-medium text-white">Waiting for the Host</div>
                    <div className="mt-0.5 text-[10px] text-[#9BA7B4]">
                      Roles are assigned privately and randomly when the match starts.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-4 lg:col-span-7">
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <MapPinPlus className="h-4 w-4 text-[#10B981]" />
                  <h2 className="text-sm font-semibold text-white">{state.boundary.label}</h2>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="rounded-full border border-white/10 bg-[#0B0E11] px-2 py-0.5 text-[#9BA7B4]">
                    {state.boundary.shape === 'CIRCLE'
                      ? `${state.boundary.radiusMeters}m radius`
                      : `${state.boundary.polygon.length} vertices`}
                  </span>
                  <span className="rounded-full border border-white/10 bg-[#0B0E11] px-2 py-0.5 text-[#9BA7B4]">
                    Capture {captureRadius}m
                  </span>
                  <span className="rounded-full border border-white/10 bg-[#0B0E11] px-2 py-0.5 text-[#9BA7B4]">
                    Ground level
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleAddLiveLocation}
                disabled={isLocating}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#38BDF8] px-3 text-xs font-semibold text-[#0B0E11] transition hover:bg-[#56C9FA] disabled:opacity-60 whitespace-nowrap"
              >
                <MapPinPlus className="h-3.5 w-3.5" />
                {isLocating
                  ? 'Locating...'
                  : state.self.isHost && state.boundary.shape === 'POLYGON'
                  ? 'Add Live Point'
                  : 'Add Live Location'}
              </button>
            </div>

            <div className="mt-3">
              <TacticalMap
                boundary={state.boundary}
                ownLocation={ownLocation}
                editable={state.self.isHost}
                onChangeBoundary={state.self.isHost ? onUpdateBoundary : undefined}
                focusTarget={focusTarget}
                onRequestGps={handleAddLiveLocation}
                className="h-[300px] min-[380px]:h-[330px] sm:h-[400px] lg:h-[430px]"
              />
            </div>

            {state.self.isHost && (
              <p className="mt-2 text-[10px] text-[#6E7B8A]">
                Host tip: tap the map to move the boundary center, or use Add Live Location to
                center it on your position.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <Shield className="h-3 w-3 text-[#10B981]" /> Capture radius
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-white">
                {captureRadius}m
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <Radar className="h-3 w-3 text-[#38BDF8]" /> Impostor ping
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-white">
                {impostorPingLabel}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <Radar className="h-3 w-3 text-[#F59E0B]" /> Normal ping
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-white">
                {normalPingLabel}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <Timer
                  className={`h-3 w-3 ${hasTimeLimit ? 'text-[#F59E0B]' : 'text-[#9BA7B4]'}`}
                />{' '}
                Time limit
              </div>
              <div
                className={`mt-1 font-mono-tabular text-lg font-semibold ${
                  hasTimeLimit ? 'text-[#F59E0B]' : 'text-white'
                }`}
              >
                {timeLimitLabel}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <ShieldCheck className="h-3 w-3 text-[#9BA7B4]" /> Max GPS error
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-white">
                {state.settings.maxCaptureAccuracyMeters}m
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141920] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] text-[#9BA7B4]">
                <Users className="h-3 w-3 text-[#9BA7B4]" /> Players
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-white">
                {state.players.length}/24
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[#6E7B8A]">
            Ground-level safety confirmed ·{' '}
            {hasTimeLimit
              ? `Time limit ${timeLimitLabel} (surviving Normal Players win at expiry)`
              : 'No time limit'}{' '}
            · No pause during active play · No proximity alerts when the Impostor approaches.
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
  impostorPingSeconds: number;
  normalPingSeconds: number;
  timeLimitSeconds: number;
  captureRadiusMeters: number;
  onContinue: () => void;
}

export const RoleRevealScreen: React.FC<RoleRevealScreenProps> = ({
  role,
  impostorPingSeconds,
  normalPingSeconds,
  timeLimitSeconds,
  captureRadiusMeters,
  onContinue,
}) => {
  const isImpostor = role === 'IMPOSTOR';
  const [imgFailed, setImgFailed] = useState(false);
  const ownPingLabel = formatIntervalSeconds(
    isImpostor ? impostorPingSeconds : normalPingSeconds
  );
  const timeLimitLabel = formatTimeLimitLabel(timeLimitSeconds);

  return (
    <div className="safe-top safe-bottom relative flex min-h-dvh w-full flex-col items-center justify-center overflow-x-hidden bg-[#0B0E11] px-4 py-6 sm:px-5 sm:py-10">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,${
          isImpostor ? 'rgba(239,68,68,0.16)' : 'rgba(16,185,129,0.16)'
        },transparent_65%)]`}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-white/12 bg-[#141920] p-5 text-center shadow-2xl shadow-black/40 sm:rounded-3xl sm:p-9">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0B0E11] px-3 py-1 text-[10px] font-medium tracking-[0.14em] text-[#9BA7B4]">
          <Shield className="h-3 w-3" />
          PRIVATE ROLE ASSIGNMENT
        </p>

        <div className="relative mx-auto mt-5 flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#0B0E11] sm:mt-6 sm:h-36 sm:w-36">
          <div
            aria-hidden="true"
            className={`absolute inset-0 opacity-40 ${
              isImpostor
                ? 'bg-[radial-gradient(circle,rgba(239,68,68,0.35),transparent_65%)]'
                : 'bg-[radial-gradient(circle,rgba(16,185,129,0.35),transparent_65%)]'
            }`}
          />
          {!imgFailed ? (
            <img
              src={isImpostor ? IMPOSTOR_IMG : PLAYER_IMG}
              alt={isImpostor ? 'Impostor tactical emblem' : 'Normal Player shield emblem'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="relative h-full w-full object-cover"
            />
          ) : isImpostor ? (
            <ShieldAlert className="relative h-14 w-14 text-[#EF4444]" />
          ) : (
            <Shield className="relative h-14 w-14 text-[#10B981]" />
          )}
        </div>

        <h1
          className={`mt-4 font-display text-4xl font-bold tracking-wide sm:mt-5 sm:text-5xl ${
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

        <div className="mt-5 grid grid-cols-2 gap-2 text-left">
          <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11] p-3">
            <div className="text-[10px] uppercase tracking-wider text-[#6E7B8A]">Your pings</div>
            <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-white">
              {ownPingLabel}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11] p-3">
            <div className="text-[10px] uppercase tracking-wider text-[#6E7B8A]">
              {timeLimitSeconds > 0 ? 'Time limit' : 'Capture'}
            </div>
            <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-white">
              {timeLimitSeconds > 0 ? timeLimitLabel : `${captureRadiusMeters}m`}
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2 border-t border-white/[0.08] pt-4 text-left text-xs text-[#9BA7B4]">
          <p>
            <strong className="text-white">Location updates:</strong>{' '}
            {isImpostor
              ? `Your own marker shows live in red. Normal Player targets refresh only on scheduled pings every ${formatIntervalSeconds(
                  impostorPingSeconds
                )}.`
              : `You and fellow Normal Players see each other live in green all the time. The Impostor's approximate position refreshes every ${formatIntervalSeconds(
                  normalPingSeconds
                )}.`}
          </p>
          <p>
            <strong className="text-white">Time limit:</strong>{' '}
            {timeLimitSeconds > 0
              ? `${timeLimitLabel}. Surviving Normal Players win when it expires.`
              : 'No limit. Match ends when the Impostor captures every Normal Player.'}
          </p>
          <p>
            <strong className="text-white">Rules:</strong> No pause, and no proximity alerts when
            players are near. Capture radius {captureRadiusMeters}m.
          </p>
          <p>
            <strong className="text-white">Safety:</strong> Stay strictly on ground level.
            Avoid rooftops, balconies, elevated structures, and roads.
          </p>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className={`mt-5 min-h-[52px] w-full rounded-xl text-base font-semibold transition active:scale-[0.98] sm:mt-6 ${
            isImpostor
              ? 'bg-[#EF4444] text-white hover:bg-[#F25959]'
              : 'bg-[#10B981] text-[#0B0E11] hover:bg-[#16CC90]'
          }`}
        >
          Enter Active Match
        </button>
        <p className="mt-2 text-[10px] text-[#6E7B8A]">Keep this screen hidden from other players.</p>
      </div>
    </div>
  );
};
