import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Crosshair,
  History,
  Link2,
  MapPin,
  Plus,
  RotateCw,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Target,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import type { SavedSession } from '../lib/storage.ts';
import type { MatchHistoryRecord, PlayerStats } from '../shared/types.ts';

const HERO_BG = '/src/assets/images/splash_hero_bg_1797618406832.jpg';

interface SplashScreenProps {
  onEnter: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onEnter }) => {
  return (
    <div className="relative flex min-h-dvh w-full flex-col justify-between overflow-x-hidden bg-[#0B0E11]">
      <div className="absolute inset-0">
        <img
          src={HERO_BG}
          alt="Quiet city park at twilight viewed from above"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-center opacity-55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0B0E11] via-[#0B0E11]/65 to-[#0B0E11]/40"
        />
      </div>

      <header className="safe-top relative z-10 flex items-center justify-between gap-2 px-4 pt-5 sm:px-10 sm:pt-8">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold tracking-wide text-[#E6EDF3]">
          <img
            src="/icon.svg"
            alt=""
            className="h-7 w-7 rounded-lg"
            referrerPolicy="no-referrer"
          />
          <span className="truncate">Sector Zero</span>
        </div>
        <PWAInstallButton compact />
      </header>

      <main className="safe-bottom relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col justify-end px-4 pt-6 pb-8 sm:px-10 sm:pb-20">
        <p className="text-[11px] font-medium tracking-wider text-[#10B981] sm:text-xs">
          Local Wi-Fi · Ground-Level GPS Multiplayer
        </p>
        <h1 className="mt-3 max-w-2xl font-display text-[clamp(2.5rem,9vw,5.75rem)] leading-[0.94] font-bold tracking-tight text-white [text-wrap:balance]">
          Real-life hide &amp; seek, synced across every phone.
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#CBD5E1] sm:mt-5 sm:text-lg">
          One Impostor. Everyone else hides inside a safe, ground-level boundary. Configurable ping
          intervals, an optional round time limit, no pause, and no proximity alerts.
        </p>

        <div className="mt-6 flex flex-col items-start gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
          <button
            type="button"
            onClick={onEnter}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#10B981] px-8 text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98] whitespace-nowrap sm:w-auto"
          >
            Enter Menu
            <ArrowRight className="h-5 w-5" />
          </button>
          <span className="text-[11px] text-[#9BA7B4] sm:text-xs">
            Ground-level safety · Zero proximity alerts
          </span>
        </div>
      </main>
    </div>
  );
};

interface MainMenuProps {
  stats: PlayerStats;
  history?: MatchHistoryRecord[];
  savedSession: SavedSession | null;
  socketStatus: string;
  onCreateGame: () => void;
  onJoinGame: () => void;
  onOpenSettings: () => void;
  onResumeSession: () => void;
  onDiscardSession: () => void;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const MainMenu: React.FC<MainMenuProps> = ({
  stats,
  history = [],
  savedSession,
  socketStatus,
  onCreateGame,
  onJoinGame,
  onOpenSettings,
  onResumeSession,
  onDiscardSession,
}) => {
  const [joinUrls, setJoinUrls] = useState<string[]>([]);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    const isLocalHost =
      typeof window !== 'undefined' &&
      /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
        window.location.hostname
      );
    if (!isLocalHost) {
      if (typeof window !== 'undefined') setJoinUrls([window.location.origin]);
      return;
    }
    fetch('/api/network')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.joinUrls) && data.joinUrls.length > 0) {
          setJoinUrls(data.joinUrls as string[]);
        } else if (typeof window !== 'undefined') {
          setJoinUrls([window.location.origin]);
        }
      })
      .catch(() => {
        if (typeof window !== 'undefined') {
          setJoinUrls([window.location.origin]);
        }
      });
  }, []);

  const winRate = stats.matchesPlayed > 0 ? Math.round((stats.wins / stats.matchesPlayed) * 100) : 0;
  const shareUrl = joinUrls[0] || '';
  const recentMatches = history.slice(0, 3);
  const connected = socketStatus === 'connected';

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard unavailable; the URL stays visible for manual copy.
    }
  };

  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-[#0B0E11]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.16),transparent_62%)]"
      />

      <header className="safe-top relative z-20 border-b border-white/[0.07] bg-[#0B0E11]/85 backdrop-blur-md">
        <div className="mx-auto flex min-h-[60px] max-w-6xl items-center justify-between gap-2 px-3 py-1.5 sm:h-16 sm:gap-4 sm:px-8 sm:py-0">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 sm:h-9 sm:w-9">
              <Crosshair className="h-4 w-4 text-[#10B981] sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-lg font-bold tracking-wide text-white sm:text-xl">
                Sector Zero
              </div>
              <div className="hidden text-[10px] font-medium tracking-[0.18em] text-[#6E7B8A] min-[340px]:block">
                FIELD COMMAND
              </div>
            </div>
          </div>

          <nav className="hidden items-center gap-1 rounded-xl border border-white/[0.07] bg-[#141920]/80 p-1 text-sm md:flex">
            <button
              type="button"
              onClick={onCreateGame}
              className="rounded-lg px-3.5 py-1.5 text-[#9BA7B4] transition hover:bg-white/5 hover:text-white"
            >
              Host
            </button>
            <button
              type="button"
              onClick={onJoinGame}
              className="rounded-lg px-3.5 py-1.5 text-[#9BA7B4] transition hover:bg-white/5 hover:text-white"
            >
              Join
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg px-3.5 py-1.5 text-[#9BA7B4] transition hover:bg-white/5 hover:text-white"
            >
              Settings
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${
                connected
                  ? 'border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]'
                  : 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? 'animate-pulse bg-[#10B981]' : 'bg-[#F59E0B]'
                }`}
              />
              {connected ? 'Server online' : 'Connecting'}
            </span>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#141920] text-[#E6EDF3] transition hover:bg-[#1E2530]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="safe-bottom relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 sm:gap-6 sm:px-8 sm:py-10">
        {savedSession && (
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#F59E0B]/30 bg-gradient-to-r from-[#F59E0B]/15 to-[#F59E0B]/5 p-4 sm:flex-row sm:items-center sm:p-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F59E0B]/15">
                <RotateCw className="h-4 w-4 text-[#F59E0B]" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold break-words text-white">
                  Active session found — Room{' '}
                  <span className="font-mono-tabular text-[#F59E0B]">{savedSession.roomCode}</span>
                </p>
                <p className="mt-0.5 text-xs text-[#CBD5E1]">
                  Connected as {savedSession.playerName}. Rejoin before the match moves on.
                </p>
              </div>
            </div>
            <div className="flex w-full shrink-0 items-center gap-2.5 sm:w-auto">
              <button
                type="button"
                onClick={onDiscardSession}
                className="min-h-[44px] flex-1 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#E6EDF3] transition hover:bg-white/5 whitespace-nowrap sm:flex-none"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={onResumeSession}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-semibold text-[#0B0E11] transition hover:bg-[#F7AA27] whitespace-nowrap sm:flex-none"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Reconnect
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-5 sm:gap-6 lg:grid-cols-12">
          <section className="flex min-w-0 flex-col gap-5 sm:gap-6 lg:col-span-8">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium tracking-wider text-[#6E7B8A]">
                <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1">
                  OPERATIONS DASHBOARD
                </span>
                <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1">
                  GROUND LEVEL ONLY
                </span>
              </div>
              <h1 className="mt-4 max-w-2xl font-display text-[clamp(2.25rem,5vw,4rem)] leading-[0.98] font-bold tracking-tight text-white [text-wrap:balance]">
                Run the next round.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#9BA7B4] sm:text-[15px]">
                Host a match, set the safe field boundary, and drop your squad into a real-life
                game of hide &amp; seek — one Impostor, everyone else on the run.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={onCreateGame}
                className="group relative flex min-h-[156px] flex-col justify-between overflow-hidden rounded-2xl bg-[#10B981] p-4 text-left text-[#062E22] transition hover:bg-[#16CC90] active:scale-[0.995] sm:min-h-[168px] sm:p-5"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -bottom-10 h-40 w-40 rounded-full border-[14px] border-[#062E22]/10"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-6 bottom-6 h-20 w-20 rounded-full border-[10px] border-[#062E22]/10"
                />
                <div className="relative flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#062E22]/10 px-2.5 py-1 text-[10px] font-semibold tracking-wider">
                    <Sparkles className="h-3 w-3" /> HOST
                  </span>
                  <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" />
                </div>
                <div className="relative">
                  <div className="font-display text-2xl font-bold leading-tight tracking-wide sm:text-[28px]">
                    Create Game
                  </div>
                  <p className="mt-1 max-w-[260px] text-xs font-medium text-[#062E22]/75">
                    Pick a safe boundary on the live map and open a lobby for your squad.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span className="rounded-full bg-[#062E22]/10 px-2 py-0.5">MAP BOUNDARY</span>
                    <span className="rounded-full bg-[#062E22]/10 px-2 py-0.5">RANDOM ROLES</span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={onJoinGame}
                className="group relative flex min-h-[156px] flex-col justify-between overflow-hidden rounded-2xl border border-white/12 bg-[#141920] p-4 text-left text-white transition hover:border-[#38BDF8]/40 hover:bg-[#17202A] active:scale-[0.995] sm:min-h-[168px] sm:p-5"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.14),transparent_70%)]"
                />
                <div className="relative flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/25 bg-[#38BDF8]/10 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-[#7DD3FC]">
                    <Users className="h-3 w-3" /> JOIN
                  </span>
                  <ArrowRight className="h-5 w-5 text-[#9BA7B4] transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                </div>
                <div className="relative">
                  <div className="font-display text-2xl font-bold leading-tight tracking-wide sm:text-[28px]">
                    Join Game
                  </div>
                  <p className="mt-1 max-w-[260px] text-xs text-[#9BA7B4]">
                    Got a 6-character code or invite link? Jump straight into the lobby.
                  </p>
                  <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B0E11] px-2.5 py-1 font-mono-tabular text-[11px] tracking-[0.25em] text-[#CBD5E1]">
                    AB12CD
                  </div>
                </div>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3 sm:p-4">
                <div className="flex items-center justify-between text-[11px] text-[#9BA7B4]">
                  Matches <Swords className="h-3.5 w-3.5 text-[#6E7B8A]" />
                </div>
                <div className="mt-1 font-mono-tabular text-xl font-semibold text-white sm:text-2xl">
                  {stats.matchesPlayed}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3 sm:p-4">
                <div className="flex items-center justify-between text-[11px] text-[#9BA7B4]">
                  Wins <Trophy className="h-3.5 w-3.5 text-[#10B981]" />
                </div>
                <div className="mt-1 font-mono-tabular text-xl font-semibold text-[#10B981] sm:text-2xl">
                  {stats.wins}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3 sm:p-4">
                <div className="flex items-center justify-between text-[11px] text-[#9BA7B4]">
                  Win rate <Target className="h-3.5 w-3.5 text-[#38BDF8]" />
                </div>
                <div className="mt-1 font-mono-tabular text-xl font-semibold text-[#38BDF8] sm:text-2xl">
                  {winRate}%
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#141920] p-3 sm:p-4">
                <div className="flex items-center justify-between text-[11px] text-[#9BA7B4]">
                  Survived <Shield className="h-3.5 w-3.5 text-[#F59E0B]" />
                </div>
                <div className="mt-1 font-mono-tabular text-xl font-semibold text-[#E6EDF3] sm:text-2xl">
                  {stats.survivedWins}
                </div>
              </div>
            </div>
          </section>

          <aside className="flex flex-col gap-4 lg:col-span-4">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#141920]">
              <div className="relative h-32">
                <img
                  src={HERO_BG}
                  alt="Aerial park boundary reference"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-full w-full object-cover opacity-60"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#141920] via-[#141920]/40 to-transparent"
                />
                <div className="absolute bottom-3 left-4 flex items-center gap-2 text-xs font-semibold text-white">
                  <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                  Field intel
                </div>
              </div>
              <div className="space-y-3 p-4 pt-2">
                <div className="flex items-start gap-3">
                  <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                  <div>
                    <div className="text-xs font-semibold text-white">Live Normal team radar</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#9BA7B4]">
                      Normal Players see each other live in green. The Impostor sees their own red
                      marker, with target pings only on schedule.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                  <div>
                    <div className="text-xs font-semibold text-white">Safety &amp; fair play</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#9BA7B4]">
                      Ground level only. No pause, no proximity alerts, and GPS-verified captures
                      near the target.
                    </p>
                  </div>
                </div>
                {shareUrl && (
                  <div className="rounded-xl border border-white/[0.07] bg-[#0B0E11] p-2.5">
                    <div className="flex items-center gap-2">
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                      <span className="min-w-0 flex-1 truncate font-mono-tabular text-[10px] text-[#CBD5E1]">
                        {shareUrl}
                      </span>
                      <button
                        type="button"
                        onClick={copyShareUrl}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-md border border-white/10 px-2.5 text-[10px] font-medium text-white transition hover:bg-white/5"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="h-3 w-3 text-[#10B981]" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 text-[#9BA7B4]" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[#6E7B8A]">
                      Share this URL with players on the same network.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141920] p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <History className="h-4 w-4 text-[#9BA7B4]" />
                  Recent matches
                </h2>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex min-h-[40px] items-center gap-0.5 px-1 text-[11px] font-medium text-[#38BDF8] transition hover:text-[#7DD3FC]"
                >
                  History <ChevronRight className="h-3 w-3" />
                </button>
              </div>
              {recentMatches.length === 0 ? (
                <div className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-5 text-center">
                  <p className="text-xs text-[#9BA7B4]">No matches yet.</p>
                  <p className="mt-1 text-[10px] text-[#6E7B8A]">
                    Your completed rounds will appear here.
                  </p>
                </div>
              ) : (
                <ul className="mt-2 divide-y divide-white/[0.06]">
                  {recentMatches.map((match) => {
                    const won = match.winner === match.myRole;
                    return (
                      <li key={match.id} className="flex items-center gap-3 py-2.5">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            won ? 'bg-[#10B981]/12 text-[#10B981]' : 'bg-[#EF4444]/12 text-[#EF4444]'
                          }`}
                        >
                          {match.myRole === 'IMPOSTOR' ? (
                            <ShieldAlert className="h-4 w-4" />
                          ) : (
                            <Shield className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-semibold ${
                                won ? 'text-[#10B981]' : 'text-[#FCA5A5]'
                              }`}
                            >
                              {won ? 'Victory' : 'Defeat'}
                            </span>
                            <span className="font-mono-tabular text-[10px] text-[#6E7B8A]">
                              {match.roomCode}
                            </span>
                          </div>
                          <div className="truncate text-[10px] text-[#9BA7B4]">
                            {match.myRole === 'IMPOSTOR' ? 'Impostor' : 'Normal'} ·{' '}
                            {match.totalPlayers} players
                          </div>
                        </div>
                        <span className="shrink-0 text-[10px] text-[#6E7B8A]">
                          {timeAgo(match.date)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#141920] text-xs font-medium text-[#E6EDF3] transition hover:bg-[#1B222C]"
            >
              <Settings className="h-4 w-4 text-[#9BA7B4]" />
              Settings, permissions &amp; full history
            </button>
          </aside>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4 text-[11px] text-[#6E7B8A]">
          <span className="inline-flex items-center gap-1.5">
            {connected ? (
              <Wifi className="h-3.5 w-3.5 text-[#10B981]" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[#F59E0B]" />
            )}
            {connected ? 'Realtime server connected' : 'Reconnecting to server'}
          </span>
          <span>Stay on ground level · No rooftops, balconies or active roads</span>
        </footer>
      </main>
    </div>
  );
};
