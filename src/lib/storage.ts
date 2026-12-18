import {
  DEFAULT_SETTINGS,
  type GameSettings,
  type MatchHistoryRecord,
  type PlayerStats,
} from '../shared/types.ts';

const HISTORY_KEY = 'sector_zero_history_v1';
const STATS_KEY = 'sector_zero_stats_v1';
const NAME_KEY = 'sector_zero_player_name_v1';
const SESSION_KEY = 'sector_zero_active_session_v1';
const SOUND_KEY = 'sector_zero_sound_enabled_v1';
const PRESET_SETTINGS_KEY = 'sector_zero_default_settings_v1';

export const EMPTY_STATS: PlayerStats = {
  matchesPlayed: 0,
  wins: 0,
  losses: 0,
  timesImpostor: 0,
  timesNormal: 0,
  impostorWins: 0,
  normalWins: 0,
  timesCaptured: 0,
  timesLeft: 0,
  timesOut: 0,
  survivedWins: 0,
};

export interface SavedSession {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  playerName: string;
}

export function loadSavedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.slice(0, 24));
  } catch {
    // ignore quota errors
  }
}

export function loadSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    if (parsed.roomCode && parsed.sessionToken && parsed.playerId) {
      return {
        roomCode: parsed.roomCode,
        playerId: parsed.playerId,
        sessionToken: parsed.sessionToken,
        playerName: parsed.playerName || 'Player',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSession(session: SavedSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore
  }
}

export function loadSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export function loadHostPresetSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(PRESET_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<GameSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveHostPresetSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(PRESET_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadHistory(): MatchHistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MatchHistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function loadStats(): PlayerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ...EMPTY_STATS };
    return { ...EMPTY_STATS, ...(JSON.parse(raw) as Partial<PlayerStats>) };
  } catch {
    return { ...EMPTY_STATS };
  }
}

export function recordMatchResult(record: MatchHistoryRecord): {
  history: MatchHistoryRecord[];
  stats: PlayerStats;
} {
  const existing = loadHistory();
  if (existing.some((r) => r.id === record.id)) {
    return { history: existing, stats: loadStats() };
  }
  const nextHistory = [record, ...existing].slice(0, 50);
  const stats = loadStats();

  if (record.winner !== 'NONE') {
    stats.matchesPlayed += 1;
    const isWin =
      (record.myRole === 'IMPOSTOR' && record.winner === 'IMPOSTOR') ||
      (record.myRole === 'NORMAL' && record.winner === 'NORMAL');

    if (isWin) stats.wins += 1;
    else stats.losses += 1;

    if (record.myRole === 'IMPOSTOR') {
      stats.timesImpostor += 1;
      if (isWin) stats.impostorWins += 1;
    } else {
      stats.timesNormal += 1;
      if (isWin) {
        stats.normalWins += 1;
        if (record.myFinalStatus === 'ACTIVE') stats.survivedWins += 1;
      }
    }

    if (record.myFinalStatus === 'CAPTURED') stats.timesCaptured += 1;
    else if (record.myFinalStatus === 'LEFT') stats.timesLeft += 1;
    else if (record.myFinalStatus === 'OUT' || record.myFinalStatus === 'DISCONNECTED_OUT') {
      stats.timesOut += 1;
    }
  }

  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory));
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }

  return { history: nextHistory, stats };
}

export function clearHistoryAndStats(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
    localStorage.removeItem(STATS_KEY);
  } catch {
    // ignore
  }
}
