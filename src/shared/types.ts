export type PlayerRole = 'IMPOSTOR' | 'NORMAL';

export type PlayerStatus =
  | 'ACTIVE'
  | 'CAPTURED'
  | 'LEFT'
  | 'OUT'
  | 'DISCONNECTED_OUT';

export type ConnectionState = 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';

export type RoomPhase = 'LOBBY' | 'ACTIVE' | 'ENDED';

export type WinnerTeam = 'IMPOSTOR' | 'NORMAL' | 'NONE';

export type BoundaryShape = 'CIRCLE' | 'POLYGON';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface GameBoundary {
  shape: BoundaryShape;
  label: string;
  center: LatLng;
  radiusMeters: number;
  polygon: LatLng[];
}

export interface GameSettings {
  captureRadiusMeters: number;
  maxCaptureAccuracyMeters: number;
  impostorPingIntervalSeconds: number;
  normalPingIntervalSeconds: number;
  // 0 = no round time limit. When > 0, surviving Normal Players win at expiry.
  timeLimitSeconds: number;
  boundaryGraceSeconds: number;
  disconnectGraceSeconds: number;
  captureConfirmReadings: number;
  groundLevelSafetyConfirmed: boolean;
  excludedHazardsNote: string;
}

export interface LocationSnapshot {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface PublicPingMarker {
  playerId: string;
  playerName: string;
  roleHint: 'TARGET' | 'IMPOSTOR';
  lat: number;
  lng: number;
  approximateRadiusMeters: number;
  timestamp: number;
}

// Live position shared only among active Normal Players on the same team.
// Never sent to the Impostor.
export interface TeamLocationMarker {
  playerId: string;
  playerName: string;
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface PlayerPublicInfo {
  id: string;
  name: string;
  isHost: boolean;
  connection: ConnectionState;
  status: PlayerStatus;
  gpsReady: boolean;
  lastAccuracyMeters: number | null;
  batteryLevel: number | null;
  lowBattery: boolean;
  spoofWarning: boolean;
  rejoinRequested: boolean;
  isOutOfBounds: boolean;
  roleRevealed: boolean;
  role?: PlayerRole;
  capturedAt?: number;
  leftAt?: number;
  outAt?: number;
}

export interface GameNotification {
  id: string;
  type: 'CAPTURE' | 'LEAVE' | 'BOUNDARY_OUT' | 'SYSTEM' | 'RECONNECT' | 'DISCONNECT' | 'GAME_END';
  message: string;
  timestamp: number;
  playerName?: string;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  timestamp: number;
}

export interface RoomResults {
  winner: WinnerTeam;
  reason: string;
  endedAt: number;
  startedAt: number | null;
  impostorName: string;
  impostorId: string;
  capturedCount: number;
  leftCount: number;
  outCount: number;
  survivorsCount: number;
  players: Array<{
    id: string;
    name: string;
    role: PlayerRole;
    status: PlayerStatus;
    isHost: boolean;
  }>;
}

export interface RoomStatePayload {
  roomCode: string;
  phase: RoomPhase;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  hostId: string;
  boundary: GameBoundary;
  settings: GameSettings;
  players: PlayerPublicInfo[];
  counts: {
    totalPlayers: number;
    activeNormal: number;
    capturedNormal: number;
    leftNormal: number;
    outNormal: number;
    connected: number;
  };
  notifications: GameNotification[];
  self: {
    id: string;
    name: string;
    isHost: boolean;
    role: PlayerRole | null;
    status: PlayerStatus;
    rejoinRequested: boolean;
    isOutOfBounds: boolean;
    outOfBoundsSince: number | null;
    spoofFlagReason: string | null;
  };
  pings: {
    intervalSeconds: number;
    lastUpdatedAt: number | null;
    markers: PublicPingMarker[];
  };
  // Live positions of other active Normal teammates (Normal viewers only).
  teamLocations: TeamLocationMarker[];
  results: RoomResults | null;
  locationDataPurged: boolean;
}

export interface MatchHistoryRecord {
  id: string;
  roomCode: string;
  date: number;
  winner: WinnerTeam;
  reason: string;
  impostorName: string;
  myName: string;
  myRole: PlayerRole;
  myFinalStatus: PlayerStatus;
  totalPlayers: number;
  capturedCount: number;
  leftCount: number;
  outCount: number;
}

export interface PlayerStats {
  matchesPlayed: number;
  wins: number;
  losses: number;
  timesImpostor: number;
  timesNormal: number;
  impostorWins: number;
  normalWins: number;
  timesCaptured: number;
  timesLeft: number;
  timesOut: number;
  survivedWins: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  captureRadiusMeters: 10,
  maxCaptureAccuracyMeters: 25,
  impostorPingIntervalSeconds: 120,
  normalPingIntervalSeconds: 360,
  timeLimitSeconds: 0,
  boundaryGraceSeconds: 30,
  disconnectGraceSeconds: 90,
  captureConfirmReadings: 2,
  groundLevelSafetyConfirmed: false,
  excludedHazardsNote: 'Ground-level only: no rooftops, balconies, elevated structures, climbing, restricted buildings, or roads.',
};

export function formatIntervalSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  if (minutes === 0) return `${secs} sec`;
  if (secs === 0) return `${minutes} min`;
  return `${minutes} min ${secs} sec`;
}

export function formatTimeLimitLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'No limit';
  return formatIntervalSeconds(seconds);
}

export const DEFAULT_BOUNDARY: GameBoundary = {
  shape: 'CIRCLE',
  label: 'Central Ground-Level Zone',
  center: { lat: 23.8103, lng: 90.4125 },
  radiusMeters: 120,
  polygon: [],
};

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function isPointInPolygon(point: LatLng, polygon: LatLng[]): boolean {
  if (polygon.length < 3) return true;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;
    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isInsideBoundary(point: LatLng, boundary: GameBoundary): boolean {
  if (boundary.shape === 'POLYGON' && boundary.polygon.length >= 3) {
    return isPointInPolygon(point, boundary.polygon);
  }
  return haversineMeters(point, boundary.center) <= boundary.radiusMeters;
}

export function distanceOutsideBoundaryMeters(point: LatLng, boundary: GameBoundary): number {
  if (isInsideBoundary(point, boundary)) return 0;
  if (boundary.shape === 'CIRCLE') {
    return Math.max(0, haversineMeters(point, boundary.center) - boundary.radiusMeters);
  }
  let minDist = Infinity;
  for (const v of boundary.polygon) {
    const d = haversineMeters(point, v);
    if (d < minDist) minDist = d;
  }
  return Number.isFinite(minDist) ? minDist : 0;
}

export function formatClockTime(timestamp: number | null): string {
  if (!timestamp) return 'Not yet';
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function approximateCoord(val: number): number {
  // Rounds to ~11m grid for privacy-preserving scheduled ping display
  return Math.round(val * 10000) / 10000;
}

/**
 * Extracts and normalizes a 6-character alphanumeric room code from raw user input,
 * including lowercase strings, spaces, hyphens, invisible characters, or full invite URLs
 * (e.g. "https://example.com/?room=ab12cd", "?code=AB12CD", "#room=AB12CD", "/join/AB12CD").
 */
export function extractRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Strip zero-width / bidi invisible formatting characters often added by messaging apps
  const stripped = raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '').trim();
  if (!stripped) return '';

  // Check URL query/hash/path formats first
  const paramMatch = stripped.match(/[?&#](?:room|code|roomCode)=([A-Za-z0-9\-_\s]{4,16})/i);
  if (paramMatch && paramMatch[1]) {
    return paramMatch[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }
  const pathMatch = stripped.match(/\/join\/([A-Za-z0-9\-_]{4,12})/i);
  if (pathMatch && pathMatch[1]) {
    return pathMatch[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  return stripped.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Client -> Server WebSocket messages
export type ClientMessage =
  | {
      type: 'room:create';
      playerName: string;
      boundary: GameBoundary;
      settings: Partial<GameSettings>;
    }
  | {
      type: 'room:join';
      roomCode: string;
      playerName: string;
      sessionToken?: string;
    }
  | {
      type: 'room:reconnect';
      roomCode: string;
      sessionToken: string;
    }
  | {
      type: 'room:rejoin_request';
      roomCode: string;
      sessionToken: string;
    }
  | {
      type: 'host:authorize_rejoin';
      targetPlayerId: string;
      approve: boolean;
    }
  | {
      type: 'host:update_boundary';
      boundary: GameBoundary;
    }
  | {
      type: 'host:update_settings';
      settings: Partial<GameSettings>;
    }
  | {
      type: 'host:start_game';
    }
  | {
      type: 'host:end_game';
    }
  | {
      type: 'player:gps_ready';
      ready: boolean;
      accuracy: number | null;
    }
  | {
      type: 'player:location';
      lat: number;
      lng: number;
      accuracy: number;
      timestamp: number;
      speed?: number | null;
      mocked?: boolean;
    }
  | {
      type: 'player:battery';
      level: number;
      low: boolean;
    }
  | {
      type: 'player:leave_game';
    }
  | {
      type: 'room:leave_lobby';
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'ping';
    };

// Server -> Client WebSocket messages
export type ServerMessage =
  | {
      type: 'session:created';
      roomCode: string;
      playerId: string;
      sessionToken: string;
      state: RoomStatePayload;
    }
  | {
      type: 'session:joined';
      roomCode: string;
      playerId: string;
      sessionToken: string;
      state: RoomStatePayload;
    }
  | {
      type: 'state:sync';
      state: RoomStatePayload;
    }
  | {
      type: 'team:locations';
      markers: TeamLocationMarker[];
    }
  | {
      type: 'notification';
      notification: GameNotification;
    }
  | {
      type: 'boundary:warning';
      message: string;
      distanceOutsideMeters: number;
      graceSeconds: number;
      outOfBoundsSince: number;
    }
  | {
      type: 'boundary:cleared';
    }
  | {
      type: 'spoof:warning';
      reason: string;
    }
  | {
      type: 'rejoin:denied';
      message: string;
    }
  | {
      type: 'chat:history';
      messages: ChatMessage[];
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    }
  | {
      type: 'pong';
      serverTime: number;
    };
