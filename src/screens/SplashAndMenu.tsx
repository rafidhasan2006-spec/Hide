import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  MapPin,
  Plus,
  RotateCw,
  Settings,
  Shield,
  Users,
  Wifi,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import type { SavedSession } from '../lib/storage.ts';
import type { PlayerStats } from '../shared/types.ts';

const HERO_BG = '/src/assets/images/splash_hero_bg_1797618406832.jpg';

interface SplashScreenProps {
  onEnter: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onEnter }) => {
  return (
    <div className="relative flex min-h-dvh w-full flex-col justify-between overflow-hidden bg-[#0B0E11]">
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

      <header className="relative z-10 flex items-center justify-between px-6 pt-8 sm:px-10">
        <div className="flex items-center gap-2.5 text-sm font-semibold tracking-wide text-[#E6EDF3]">
          <img
            src="/icon.svg"
            alt=""
            className="h-7 w-7 rounded-lg"
            referrerPolicy="no-referrer"
          />
          <span>Sector Zero</span>
        </div>
        <PWAInstallButton compact />
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col justify-end px-6 pb-14 sm:px-10 sm:pb-20">
        <p className="text-xs font-medium tracking-wider text-[#10B981]">
          Local Wi-Fi · Ground-Level GPS Multiplayer
        </p>
        <h1 className="mt-3 max-w-2xl font-display text-[clamp(3rem,9vw,5.75rem)] leading-[0.94] font-bold tracking-tight text-white [text-wrap:balance]">
          Real-life hide &amp; seek, synced across every phone.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-[#CBD5E1] sm:text-lg">
          One Impostor. Everyone else hides inside a safe, ground-level boundary.
          No time limit, no pause, and scheduled location pings every 2 and 6 minutes.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={onEnter}
            className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-[#10B981] px-8 text-base font-semibold text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.98] whitespace-nowrap"
          >
            Enter Menu
            <ArrowRight className="h-5 w-5" />
          </button>
          <span className="text-xs text-[#9BA7B4]">
            10m capture verification · Zero proximity alerts
          </span>
        </div>
      </main>
    </div>
  );
};

interface MainMenuProps {
  stats: PlayerStats;
  savedSession: SavedSession | null;
  socketStatus: string;
  onCreateGame: () => void;
  onJoinGame: () => void;
  onOpenSettings: () => void;
  onResumeSession: () => void;
  onDiscardSession: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  stats,
  savedSession,
  socketStatus,
  onCreateGame,
  onJoinGame,
  onOpenSettings,
  onResumeSession,
  onDiscardSession,
}) => {
  const [joinUrls, setJoinUrls] = useState<string[]>([]);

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

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11]">
      <header className="border-b border-white/[0.08] bg-[#0B0E11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5 sm:px-8">
          <div className="font-display text-2xl font-bold tracking-wide text-white whitespace-nowrap shrink-0">
            Sector Zero
          </div>
          <nav className="hidden items-center gap-6 text-sm text-[#9BA7B4] sm:flex">
            <button
              type="button"
              onClick={onCreateGame}
              className="hover:text-white transition whitespace-nowrap shrink-0"
            >
              Host Game
            </button>
            <button
              type="button"
              onClick={onJoinGame}
              className="hover:text-white transition whitespace-nowrap shrink-0"
            >
              Join Room
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="hover:text-white transition whitespace-nowrap shrink-0"
            >
              Settings &amp; Stats
            </button>
          </nav>
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#141920] text-[#E6EDF3] transition hover:bg-[#1E2530] sm:hidden"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12">
        {savedSession && (
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-semibold text-white">
                Active session found — Room{' '}
                <span className="font-mono-tabular text-[#F59E0B]">{savedSession.roomCode}</span>
              </p>
              <p className="mt-1 text-xs text-[#CBD5E1]">
                Connected as {savedSession.playerName}. Return to your room or clear the session.
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onDiscardSession}
                className="min-h-[42px] rounded-xl border border-white/15 px-4 text-xs font-medium text-[#E6EDF3] hover:bg-white/5 whitespace-nowrap"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={onResumeSession}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-semibold text-[#0B0E11] hover:bg-[#F7AA27] whitespace-nowrap"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Reconnect
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
          {/* Primary Action Panel */}
          <section className="flex flex-col justify-between lg:col-span-7">
            <div>
              <p className="text-xs font-medium text-[#9BA7B4]">
                Server:{' '}
                <span
                  className={
                    socketStatus === 'connected' ? 'text-[#10B981]' : 'text-[#F59E0B]'
                  }
                >
                  {socketStatus === 'connected' ? 'Connected' : 'Connecting'}
                </span>
                {' · '}Ground-level play only
              </p>
              <h1 className="mt-3 font-display text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-bold tracking-tight text-white [text-wrap:balance]">
                Choose your role on the field.
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#9BA7B4]">
                Host a match to define the permitted ground-level boundary on the live map,
                or enter a 6-character Room Code to join players on the same Wi-Fi network.
              </p>

              <div className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onCreateGame}
                  className="group flex min-h-[112px] flex-col justify-between rounded-2xl bg-[#10B981] p-5 text-left text-[#0B0E11] transition hover:bg-[#16CC90] active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between">
                    <Plus className="h-6 w-6" />
                    <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold tracking-wide">
                      Create Game
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-[#0B0E11]/80">
                      Set safe boundary &amp; host room
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onJoinGame}
                  className="group flex min-h-[112px] flex-col justify-between rounded-2xl border border-white/12 bg-[#141920] p-5 text-left text-white transition hover:border-white/25 hover:bg-[#1B222C] active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between">
                    <Users className="h-6 w-6 text-[#10B981]" />
                    <ArrowRight className="h-5 w-5 text-[#9BA7B4] transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold tracking-wide">
                      Join Game
                    </div>
                    <p className="mt-0.5 text-xs text-[#9BA7B4]">
                      Enter a 6-character Room Code
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Quiet stats strip */}
            <div className="mt-10 grid grid-cols-3 divide-x divide-white/[0.08] border-t border-white/[0.08] pt-6">
              <div className="pr-4">
                <div className="font-mono-tabular text-2xl font-semibold text-white">
                  {stats.matchesPlayed}
                </div>
                <div className="mt-0.5 text-xs text-[#9BA7B4]">Matches</div>
              </div>
              <div className="px-4">
                <div className="font-mono-tabular text-2xl font-semibold text-[#10B981]">
                  {stats.wins}
                </div>
                <div className="mt-0.5 text-xs text-[#9BA7B4]">Wins</div>
              </div>
              <div className="pl-4">
                <div className="font-mono-tabular text-2xl font-semibold text-[#E6EDF3]">
                  {stats.survivedWins}
                </div>
                <div className="mt-0.5 text-xs text-[#9BA7B4]">Survived</div>
              </div>
            </div>
          </section>

          {/* Visual Field Rules & Local Wi-Fi Card */}
          <aside className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141920] p-6 lg:col-span-5">
            <div>
              <div className="relative h-40 overflow-hidden rounded-xl bg-[#0B0E11]">
                <img
                  src={HERO_BG}
                  alt="Aerial park boundary reference"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-full w-full object-cover opacity-70"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#141920] via-transparent to-transparent"
                />
                <div className="absolute bottom-3 left-3 text-xs font-medium text-[#E6EDF3]">
                  Rule Summary · Active Outdoor Play
                </div>
              </div>

              <ul className="mt-5 divide-y divide-white/[0.06] text-sm">
                <li className="flex items-start gap-3 py-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <div>
                    <span className="font-medium text-white">Exact ping intervals</span>
                    <p className="mt-0.5 text-xs text-[#9BA7B4]">
                      Impostor sees targets every 2 min. Normal Players see the Impostor every 6 min.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 py-3">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                  <div>
                    <span className="font-medium text-white">Safety &amp; fair play</span>
                    <p className="mt-0.5 text-xs text-[#9BA7B4]">
                      Ground level only. No time limit, no pause button, and no proximity alerts.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 py-3">
                  <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-white">Same Wi-Fi connection</span>
                    <p className="mt-0.5 text-xs text-[#9BA7B4]">
                      Connect every Android smartphone to the same Wi-Fi network and open this app URL.
                    </p>
                    {joinUrls.length > 0 && (
                      <div className="mt-2 font-mono-tabular text-[11px] text-[#10B981] truncate">
                        {joinUrls[0]}
                      </div>
                    )}
                  </div>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-sm font-medium text-[#E6EDF3] transition hover:bg-white/5"
            >
              <Settings className="h-4 w-4 text-[#9BA7B4]" />
              Settings, Permissions &amp; History
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
};
