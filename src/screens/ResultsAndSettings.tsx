import React, { useState } from 'react';
import {
  ArrowLeft,
  Shield,
  ShieldAlert,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  formatClockTime,
  type GameSettings,
  type MatchHistoryRecord,
  type PlayerStats,
  type RoomResults,
} from '../shared/types.ts';

interface GameResultsScreenProps {
  results: RoomResults;
  locationDataPurged: boolean;
  onPlayAgain: () => void;
  onBackToMenu: () => void;
}

export const GameResultsScreen: React.FC<GameResultsScreenProps> = ({
  results,
  locationDataPurged,
  onPlayAgain,
  onBackToMenu,
}) => {
  const isImpostorWin = results.winner === 'IMPOSTOR';
  const isNormalWin = results.winner === 'NORMAL';

  return (
    <div className="safe-top safe-bottom flex min-h-dvh w-full flex-col bg-[#0B0E11] px-4 py-6 sm:px-5 sm:py-12">
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-5 sm:gap-6">
        <div className="rounded-2xl border border-white/12 bg-[#141920] p-5 text-center sm:rounded-3xl sm:p-9">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl sm:h-16 sm:w-16 ${
              isImpostorWin
                ? 'bg-[#EF4444]/15 text-[#EF4444]'
                : isNormalWin
                ? 'bg-[#10B981]/15 text-[#10B981]'
                : 'bg-white/10 text-[#E6EDF3]'
            }`}
          >
            {isImpostorWin ? (
              <ShieldAlert className="h-8 w-8" />
            ) : isNormalWin ? (
              <Trophy className="h-8 w-8" />
            ) : (
              <Shield className="h-8 w-8" />
            )}
          </div>

          <h1
            className={`mt-4 font-display text-4xl font-bold tracking-wide break-words sm:mt-5 sm:text-5xl ${
              isImpostorWin
                ? 'text-[#EF4444]'
                : isNormalWin
                ? 'text-[#10B981]'
                : 'text-white'
            }`}
          >
            {isImpostorWin
              ? 'Impostor Wins'
              : isNormalWin
              ? 'Normal Players Win'
              : 'Session Ended'}
          </h1>

          <p className="mt-2.5 text-sm leading-relaxed text-[#CBD5E1]">{results.reason}</p>

          <p className="mt-3 text-xs text-[#9BA7B4]">
            Impostor identity:{' '}
            <strong className="text-white">{results.impostorName}</strong>
            {' · '}
            Ended at{' '}
            <span className="font-mono-tabular">{formatClockTime(results.endedAt)}</span>
          </p>

          {/* Summary counts: Left strictly distinct from Captured */}
          <div className="mt-6 grid grid-cols-4 gap-1.5 border-y border-white/[0.08] py-4 sm:mt-7 sm:gap-2 sm:py-5">
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-[#10B981] sm:text-2xl">
                {results.survivorsCount}
              </div>
              <div className="text-[10px] text-[#9BA7B4] sm:text-[11px]">Active</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-[#EF4444] sm:text-2xl">
                {results.capturedCount}
              </div>
              <div className="text-[10px] text-[#9BA7B4] sm:text-[11px]">Captured</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-[#F59E0B] sm:text-2xl">
                {results.leftCount}
              </div>
              <div className="text-[10px] text-[#9BA7B4] sm:text-[11px]">Left</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-[#CBD5E1] sm:text-2xl">
                {results.outCount}
              </div>
              <div className="text-[10px] text-[#9BA7B4] sm:text-[11px]">Out</div>
            </div>
          </div>

          <ul className="mt-5 divide-y divide-white/[0.06] text-left text-sm">
            {results.players.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <span className="font-medium text-white">{p.name}</span>
                  <span
                    className={`ml-2 text-xs ${
                      p.role === 'IMPOSTOR' ? 'text-[#EF4444]' : 'text-[#9BA7B4]'
                    }`}
                  >
                    {p.role === 'IMPOSTOR' ? 'Impostor' : 'Normal Player'}
                  </span>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    p.status === 'ACTIVE'
                      ? 'text-[#10B981]'
                      : p.status === 'CAPTURED'
                      ? 'text-[#EF4444]'
                      : 'text-[#F59E0B]'
                  }`}
                >
                  {p.status === 'DISCONNECTED_OUT' ? 'OFFLINE OUT' : p.status}
                </span>
              </li>
            ))}
          </ul>

          {locationDataPurged && (
            <p className="mt-6 text-[11px] text-[#6E7B8A]">
              Temporary GPS coordinates and movement data were deleted from the server after this
              match ended.
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:gap-3">
            <button
              type="button"
              onClick={onBackToMenu}
              className="min-h-[48px] flex-1 rounded-xl border border-white/15 text-sm font-medium text-[#E6EDF3] hover:bg-white/5"
            >
              Main Menu
            </button>
            <button
              type="button"
              onClick={onPlayAgain}
              className="min-h-[48px] flex-1 rounded-xl bg-[#10B981] text-sm font-semibold text-[#0B0E11] hover:bg-[#16CC90]"
            >
              Host New Game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SettingsScreenProps {
  settings: GameSettings;
  soundEnabled: boolean;
  stats: PlayerStats;
  history: MatchHistoryRecord[];
  onSaveSettings: (next: GameSettings) => void;
  onToggleSound: (enabled: boolean) => void;
  onResetStats: () => void;
  onBack: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  soundEnabled,
  stats,
  history,
  onSaveSettings,
  onToggleSound,
  onResetStats,
  onBack,
}) => {
  const [draft, setDraft] = useState<GameSettings>(settings);
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const handleSave = () => {
    onSaveSettings(draft);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#0B0E11]">
      <header className="safe-top sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-8">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-sm text-[#9BA7B4] hover:text-white sm:gap-2 sm:px-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <h1 className="min-w-0 truncate font-display text-lg font-bold tracking-wide text-white sm:text-xl">
            Settings &amp; History
          </h1>
          <div className="w-11 shrink-0 sm:w-16" />
        </div>
      </header>

      <main className="safe-bottom mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-4 px-4 py-4 sm:gap-6 sm:px-8 sm:py-6 lg:grid-cols-12">
        {/* Host Defaults & Audio */}
        <section className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-6">
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-white">Default Host Game Rules</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[#9BA7B4] sm:text-xs">
              Applied automatically whenever you create a new room. Set default ping intervals,
              capture rules, and an optional round time limit.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:gap-4">
              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Capture radius (m)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={30}
                  value={draft.captureRadiusMeters}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      captureRadiusMeters: Number(e.target.value) || 10,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Max GPS error (m)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={50}
                  value={draft.maxCaptureAccuracyMeters}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      maxCaptureAccuracyMeters: Number(e.target.value) || 25,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Impostor ping (sec)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={60}
                  max={600}
                  step={30}
                  value={draft.impostorPingIntervalSeconds}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      impostorPingIntervalSeconds: Number(e.target.value) || 120,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Normal ping (sec)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={120}
                  max={1200}
                  step={30}
                  value={draft.normalPingIntervalSeconds}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      normalPingIntervalSeconds: Number(e.target.value) || 360,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Round time limit (min)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={240}
                  step={1}
                  placeholder="No limit"
                  value={
                    draft.timeLimitSeconds > 0
                      ? String(Math.round((draft.timeLimitSeconds / 60) * 10) / 10)
                      : ''
                  }
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === '' ? NaN : Number(raw);
                    setDraft((d) => ({
                      ...d,
                      timeLimitSeconds:
                        raw === '' || !Number.isFinite(num) || num <= 0
                          ? 0
                          : Math.round(Math.min(240, Math.max(1, num)) * 60),
                    }));
                  }}
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white placeholder-[#5C6875] focus:border-[#F59E0B] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
                <span className="mt-1 block text-[10px] leading-tight text-[#6E7B8A]">
                  1–240 min · blank = no limit
                </span>
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Boundary grace (sec)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={15}
                  max={120}
                  value={draft.boundaryGraceSeconds}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      boundaryGraceSeconds: Number(e.target.value) || 30,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-[#9BA7B4]">Disconnect grace (sec)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={30}
                  max={300}
                  value={draft.disconnectGraceSeconds}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      disconnectGraceSeconds: Number(e.target.value) || 90,
                    }))
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0E11] px-3 font-mono-tabular text-base text-white focus:border-[#10B981] focus:outline-none sm:min-h-[42px] sm:text-sm"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={handleSave}
              className="mt-5 min-h-[48px] w-full rounded-xl bg-[#10B981] text-sm font-semibold text-[#0B0E11] hover:bg-[#16CC90]"
            >
              {savedToast ? 'Defaults Saved' : 'Save Host Defaults'}
            </button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-[180px]">
                <h2 className="text-sm font-semibold text-white">Event notification sound</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#9BA7B4] sm:text-xs">
                  Chimes for captures, leaves, and game end only. Proximity alerts do not exist.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleSound(!soundEnabled)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 text-xs font-medium ${
                  soundEnabled
                    ? 'border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]'
                    : 'border-white/12 text-[#9BA7B4]'
                }`}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                {soundEnabled ? 'On' : 'Muted'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 text-xs leading-relaxed text-[#9BA7B4] sm:p-5">
            <h2 className="text-sm font-semibold text-white">Privacy, GPS &amp; Safety</h2>
            <p className="mt-2">
              Location access is requested transparently and collected exclusively during an active
              game session so the server can enforce boundaries, scheduled pings, capture
              verification, and an optional round time limit. All temporary coordinates are deleted
              immediately when the game ends.
            </p>
            <p className="mt-2">
              Keep games strictly on ground level. Exclude rooftops, balconies, elevated
              structures, climbing areas, restricted buildings, and roads. Altitude data is never
              used to determine height.
            </p>
          </div>
        </section>

        {/* Stats & Game History */}
        <section className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-6">
          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Player Statistics</h2>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-xs text-[#EF4444] hover:bg-white/5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-white/[0.08] pt-4 text-xs sm:mt-4 sm:gap-4">
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-white">
                  {stats.matchesPlayed}
                </div>
                <div className="text-[#9BA7B4]">Played</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-[#10B981]">
                  {stats.wins}
                </div>
                <div className="text-[#9BA7B4]">Wins</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-[#EF4444]">
                  {stats.timesCaptured}
                </div>
                <div className="text-[#9BA7B4]">Captured</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-white">
                  {stats.impostorWins}/{stats.timesImpostor}
                </div>
                <div className="text-[#9BA7B4]">Impostor W/G</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-white">
                  {stats.normalWins}/{stats.timesNormal}
                </div>
                <div className="text-[#9BA7B4]">Normal W/G</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl font-semibold text-[#F59E0B]">
                  {stats.timesLeft}
                </div>
                <div className="text-[#9BA7B4]">Left</div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#141920] p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-white">Match History</h2>
            {history.length === 0 ? (
              <p className="mt-3 text-xs text-[#9BA7B4]">
                No completed matches recorded on this device yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06] text-xs">
                {history.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="font-medium text-white">
                        {item.winner === 'IMPOSTOR'
                          ? 'Impostor won'
                          : item.winner === 'NORMAL'
                          ? 'Normal Players won'
                          : 'Session ended'}
                        <span className="ml-2 font-mono-tabular text-[#6E7B8A]">
                          {item.roomCode}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[#9BA7B4]">
                        {item.myRole === 'IMPOSTOR' ? 'Impostor' : 'Normal'} ·{' '}
                        {item.myFinalStatus} · {item.capturedCount} captured, {item.leftCount} left
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-tabular text-[10px] text-[#6E7B8A]">
                      {new Date(item.date).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>

      <ConfirmDialog
        open={confirmClear}
        title="Clear local history and stats?"
        description="This permanently removes your saved match history and player statistics from this device."
        confirmLabel="Clear Data"
        onConfirm={() => {
          setConfirmClear(false);
          onResetStats();
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};
