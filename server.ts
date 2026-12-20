import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { get as blobGet, put as blobPut } from '@vercel/blob';
import {
  DEFAULT_BOUNDARY,
  DEFAULT_SETTINGS,
  approximateCoord,
  distanceOutsideBoundaryMeters,
  extractRoomCode,
  formatTimeLimitLabel,
  haversineMeters,
  isInsideBoundary,
  type ClientMessage,
  type ChatMessage,
  type ConnectionState,
  type GameBoundary,
  type GameNotification,
  type GameSettings,
  type LocationSnapshot,
  type PlayerPublicInfo,
  type PlayerRole,
  type PlayerStatus,
  type PublicPingMarker,
  type RoomPhase,
  type RoomResults,
  type RoomStatePayload,
  type ServerMessage,
  type TeamLocationMarker,
  type WinnerTeam,
} from './src/shared/types.ts';

interface ServerPlayer {
  id: string;
  sessionToken: string;
  name: string;
  isHost: boolean;
  connection: ConnectionState;
  status: PlayerStatus;
  role: PlayerRole | null;
  gpsReady: boolean;
  lastAccuracyMeters: number | null;
  batteryLevel: number | null;
  lowBattery: boolean;
  rejoinRequested: boolean;
  ws: WebSocket | null;
  disconnectedAt: number | null;
  disconnectTimer: NodeJS.Timeout | null;
  // Ephemeral GPS state — strictly purged on session end
  lastLocation: LocationSnapshot | null;
  spoofWarning: boolean;
  spoofFlagReason: string | null;
  consecutiveIdenticalFixes: number;
  outOfBoundsSince: number | null;
  outOfBoundsTimer: NodeJS.Timeout | null;
  lastAccuracyBroadcastAt?: number;
  chatTimestamps?: number[];
  capturedAt?: number;
  leftAt?: number;
  outAt?: number;
}

interface GameRoom {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  hostId: string;
  impostorId: string | null;
  boundary: GameBoundary;
  settings: GameSettings;
  players: Map<string, ServerPlayer>;
  notifications: GameNotification[];
  // Ephemeral private team chat for Normal Players only (never sent to the Impostor)
  chatMessages: ChatMessage[];
  // Consecutive reliable inside-capture-radius counts keyed by normalPlayerId
  captureStreaks: Map<string, { count: number; lastSeenAt: number }>;
  // Scheduled location snapshots (STRICTLY refreshed on exact intervals)
  impostorPingSnapshot: {
    lastUpdatedAt: number | null;
    markers: PublicPingMarker[];
  };
  normalPingSnapshot: {
    lastUpdatedAt: number | null;
    markers: PublicPingMarker[];
  };
  impostorPingTimer: NodeJS.Timeout | null;
  normalPingTimer: NodeJS.Timeout | null;
  timeLimitTimer: NodeJS.Timeout | null;
  results: RoomResults | null;
  locationDataPurged: boolean;
  cleanupTimer: NodeJS.Timeout | null;
  // Set when a room was restored from durable storage on this instance
  hydratedAt: number | null;
}

const PORT = Number(process.env.PORT || 3000);
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_NOTIFICATIONS = 60;
const MAX_CHAT_MESSAGE_LENGTH = 280;
const MAX_CHAT_HISTORY = 100;
const CHAT_RATE_WINDOW_MS = 5000;
const CHAT_RATE_MAX_MESSAGES = 5;
const MAX_PLAUSIBLE_SPEED_MPS = 18; // ~65 km/h ground foot limit
const CAPTURE_STREAK_RESET_MS = 18000;
const ENDED_ROOM_TTL_MS = 45 * 60 * 1000; // 45 min after end

const rooms = new Map<string, GameRoom>();
const socketMeta = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();
const messageQueues = new WeakMap<WebSocket, Promise<void>>();
const DATA_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'sector-zero-data')
  : path.resolve(process.cwd(), 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
let persistTimer: NodeJS.Timeout | null = null;

// ---------------------------------------------------------------------------
// Durable state storage
// ---------------------------------------------------------------------------
// Vercel Functions are stateless: instances are recycled and a WebSocket
// connection is closed after the function's max duration (300s on Hobby).
// Room state therefore has to live outside the instance memory.
// Priority: Upstash/Redis REST (if configured) -> Vercel Blob -> local file.
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const HAS_BLOB_STORE = Boolean(
  process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID
);
type StorageKind = 'redis' | 'blob' | 'file';
const STORAGE_KIND: StorageKind =
  REDIS_URL && REDIS_TOKEN ? 'redis' : HAS_BLOB_STORE ? 'blob' : 'file';
const REDIS_SNAPSHOT_KEY = 'sector-zero:rooms:v1';
const BLOB_SNAPSHOT_PATH = 'sector-zero/rooms.json';
const INSTANCE_ID = crypto.randomBytes(3).toString('hex');
let lastSavedSignature = '';
let saveInFlight = false;
let saveDirty = false;
let hydrateInFlight: Promise<void> | null = null;
let lastHydrateAt = 0;

interface PersistedPlayer {
  id: string;
  sessionToken: string;
  name: string;
  isHost: boolean;
  status: PlayerStatus;
  role: PlayerRole | null;
  gpsReady: boolean;
  lastAccuracyMeters: number | null;
  batteryLevel: number | null;
  lowBattery: boolean;
  rejoinRequested: boolean;
  capturedAt?: number;
  leftAt?: number;
  outAt?: number;
}

interface PersistedRoom {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  hostId: string;
  impostorId: string | null;
  boundary: GameBoundary;
  settings: GameSettings;
  players: PersistedPlayer[];
  notifications: GameNotification[];
  results: RoomResults | null;
  locationDataPurged: boolean;
}

function buildRoomsPayload(): PersistedRoom[] {
  const now = Date.now();
  const payload: PersistedRoom[] = [];
  for (const room of rooms.values()) {
    // Skip stale ended rooms and omit all temporary GPS coordinates
    if (room.phase === 'ENDED' && room.endedAt && now - room.endedAt > ENDED_ROOM_TTL_MS) {
      continue;
    }
    payload.push({
      code: room.code,
      phase: room.phase,
      createdAt: room.createdAt,
      startedAt: room.startedAt,
      endedAt: room.endedAt,
      hostId: room.hostId,
      impostorId: room.impostorId,
      boundary: room.boundary,
      settings: room.settings,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        sessionToken: p.sessionToken,
        name: p.name,
        isHost: p.isHost,
        status: p.status,
        role: p.role,
        gpsReady: p.gpsReady,
        lastAccuracyMeters: room.phase === 'ENDED' ? null : p.lastAccuracyMeters,
        batteryLevel: p.batteryLevel,
        lowBattery: p.lowBattery,
        rejoinRequested: p.rejoinRequested,
        capturedAt: p.capturedAt,
        leftAt: p.leftAt,
        outAt: p.outAt,
      })),
      notifications: room.notifications.slice(0, MAX_NOTIFICATIONS),
      results: room.results,
      locationDataPurged: room.locationDataPurged,
    });
  }
  return payload;
}

// Volatile GPS accuracy jitter changes on nearly every lobby reading and is not
// worth a remote storage write, so it is excluded from the change signature.
function snapshotSignature(payload: PersistedRoom[]): string {
  return JSON.stringify(payload, (key, value) =>
    key === 'lastAccuracyMeters' ? undefined : value
  );
}

async function writeFileSnapshot(payload: PersistedRoom[]): Promise<void> {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${ROOMS_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpPath, ROOMS_FILE);
  } catch (err) {
    console.warn('Could not persist rooms snapshot:', err);
  }
}

async function writeRedisSnapshot(json: string): Promise<void> {
  const res = await fetch(
    `${REDIS_URL.replace(/\/$/, '')}/set/${encodeURIComponent(REDIS_SNAPSHOT_KEY)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'text/plain',
      },
      body: json,
    }
  );
  if (!res.ok) {
    throw new Error(`Redis SET failed with status ${res.status}`);
  }
}

async function writeBlobSnapshot(json: string): Promise<void> {
  await blobPut(BLOB_SNAPSHOT_PATH, json, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
}

async function writeRoomsSnapshot(): Promise<void> {
  if (saveInFlight) {
    saveDirty = true;
    return;
  }
  saveInFlight = true;
  try {
    do {
      saveDirty = false;
      const payload = buildRoomsPayload();
      const signature = snapshotSignature(payload);
      if (signature === lastSavedSignature) continue;
      lastSavedSignature = signature;
      const json = JSON.stringify(payload);
      try {
        if (STORAGE_KIND === 'redis') {
          await writeRedisSnapshot(json);
        } else if (STORAGE_KIND === 'blob') {
          await writeBlobSnapshot(json);
        } else {
          await writeFileSnapshot(payload);
        }
      } catch (err) {
        // Allow a later broadcast to retry this change
        lastSavedSignature = '';
        console.warn('Could not persist rooms snapshot:', err);
      }
    } while (saveDirty);
  } finally {
    saveInFlight = false;
  }
}

function schedulePersistRooms(immediate = false): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (immediate) {
    void writeRoomsSnapshot();
    return;
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void writeRoomsSnapshot();
  }, STORAGE_KIND === 'file' ? 250 : 800);
}

async function readRawSnapshot(): Promise<string | null> {
  if (STORAGE_KIND === 'redis') {
    const res = await fetch(
      `${REDIS_URL.replace(/\/$/, '')}/get/${encodeURIComponent(REDIS_SNAPSHOT_KEY)}`,
      {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
      }
    );
    if (!res.ok) {
      throw new Error(`Redis GET failed with status ${res.status}`);
    }
    const data = (await res.json()) as { result?: unknown };
    return typeof data.result === 'string' ? data.result : null;
  }
  if (STORAGE_KIND === 'blob') {
    const result = await blobGet(BLOB_SNAPSHOT_PATH, {
      access: 'private',
      useCache: false,
    });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return await new Response(result.stream).text();
  }
  if (!fs.existsSync(ROOMS_FILE)) return null;
  return fs.readFileSync(ROOMS_FILE, 'utf8');
}

function restoreRoomsFromSnapshot(parsed: PersistedRoom[]): number {
  let restored = 0;
  const now = Date.now();
  for (const r of parsed) {
    if (!r || typeof r.code !== 'string' || !Array.isArray(r.players)) continue;
    if (r.phase === 'ENDED' && r.endedAt && now - r.endedAt > ENDED_ROOM_TTL_MS) continue;
    const code = extractRoomCode(r.code);
    if (code.length !== 6) continue;
    // Never overwrite a room that is already live on this instance
    if (rooms.has(code)) continue;

    const players = new Map<string, ServerPlayer>();
    for (const p of r.players) {
      players.set(p.id, {
        id: p.id,
        sessionToken: p.sessionToken,
        name: sanitizeName(p.name),
        isHost: Boolean(p.isHost),
        connection: 'OFFLINE',
        status: p.status,
        role: p.role ?? null,
        gpsReady: Boolean(p.gpsReady),
        lastAccuracyMeters: r.phase === 'ENDED' ? null : p.lastAccuracyMeters ?? null,
        batteryLevel: p.batteryLevel ?? null,
        lowBattery: Boolean(p.lowBattery),
        rejoinRequested: Boolean(p.rejoinRequested),
        ws: null,
        disconnectedAt: now,
        disconnectTimer: null,
        lastLocation: null,
        spoofWarning: false,
        spoofFlagReason: null,
        consecutiveIdenticalFixes: 0,
        outOfBoundsSince: null,
        outOfBoundsTimer: null,
        capturedAt: p.capturedAt,
        leftAt: p.leftAt,
        outAt: p.outAt,
      });
    }

    const room: GameRoom = {
      code,
      phase: r.phase,
      createdAt: r.createdAt || now,
      startedAt: r.startedAt ?? null,
      endedAt: r.endedAt ?? null,
      hostId: r.hostId,
      impostorId: r.impostorId ?? null,
      boundary: sanitizeBoundary(r.boundary, DEFAULT_BOUNDARY),
      settings: sanitizeSettings(DEFAULT_SETTINGS, r.settings),
      players,
      notifications: Array.isArray(r.notifications) ? r.notifications.slice(0, MAX_NOTIFICATIONS) : [],
      chatMessages: [],
      captureStreaks: new Map(),
      impostorPingSnapshot: { lastUpdatedAt: null, markers: [] },
      normalPingSnapshot: { lastUpdatedAt: null, markers: [] },
      impostorPingTimer: null,
      normalPingTimer: null,
      timeLimitTimer: null,
      results: r.results ?? null,
      locationDataPurged: Boolean(r.locationDataPurged),
      cleanupTimer: null,
      hydratedAt: now,
    };
    rooms.set(code, room);
    restored += 1;

    if (room.phase === 'ENDED') {
      const remaining = Math.max(60_000, ENDED_ROOM_TTL_MS - (now - (room.endedAt ?? now)));
      room.cleanupTimer = setTimeout(() => {
        rooms.delete(room.code);
        schedulePersistRooms();
      }, remaining);
      continue;
    }

    // Re-arm timers that only exist in instance memory. Connected clients are
    // expected to reconnect within seconds; the normal disconnect grace period
    // protects them from being dropped during the handover.
    if (room.phase === 'ACTIVE') {
      startPingSchedulers(room);
    }
    for (const player of room.players.values()) {
      if (player.status === 'ACTIVE' || player.status === 'CAPTURED') {
        armPlayerDisconnectTimer(room, player);
      }
    }
  }
  return restored;
}

async function loadPersistedRooms(): Promise<void> {
  try {
    const raw = await readRawSnapshot();
    if (!raw) return;
    const parsed = JSON.parse(raw) as PersistedRoom[];
    if (!Array.isArray(parsed)) return;
    restoreRoomsFromSnapshot(parsed);
    lastSavedSignature = snapshotSignature(parsed);
  } catch (err) {
    console.warn('Could not load persisted rooms:', err);
  }
}

// Fetch the latest snapshot from durable storage when a room is missing on this
// instance (e.g. a reconnect landed on a freshly started instance).
async function refreshRoomsFromStore(): Promise<void> {
  if (hydrateInFlight) {
    await hydrateInFlight;
    return;
  }
  if (Date.now() - lastHydrateAt < 1000) return;
  hydrateInFlight = (async () => {
    try {
      const raw = await readRawSnapshot();
      if (!raw) return;
      const parsed = JSON.parse(raw) as PersistedRoom[];
      if (Array.isArray(parsed)) {
        restoreRoomsFromSnapshot(parsed);
      }
    } catch (err) {
      console.warn('Could not refresh rooms from storage:', err);
    } finally {
      lastHydrateAt = Date.now();
      hydrateInFlight = null;
    }
  })();
  await hydrateInFlight;
}

function generateRoomCode(): string {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
    }
  } while (rooms.has(code));
  return code;
}

function generateId(prefix = 'p'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function generateToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned.length > 0 ? cleaned : 'Player';
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeSettings(
  current: GameSettings,
  incoming?: Partial<GameSettings>
): GameSettings {
  if (!incoming) return current;
  return {
    captureRadiusMeters: clampNumber(
      incoming.captureRadiusMeters,
      5,
      30,
      current.captureRadiusMeters
    ),
    maxCaptureAccuracyMeters: clampNumber(
      incoming.maxCaptureAccuracyMeters,
      10,
      50,
      current.maxCaptureAccuracyMeters
    ),
    // Exact mandated defaults: 2 min (120s) for Impostor, 6 min (360s) for Normal Players
    impostorPingIntervalSeconds: clampNumber(
      incoming.impostorPingIntervalSeconds,
      60,
      600,
      current.impostorPingIntervalSeconds
    ),
    normalPingIntervalSeconds: clampNumber(
      incoming.normalPingIntervalSeconds,
      120,
      1200,
      current.normalPingIntervalSeconds
    ),
    timeLimitSeconds: (() => {
      const raw = incoming.timeLimitSeconds;
      if (raw === undefined || raw === null || (raw as unknown) === '') {
        return current.timeLimitSeconds;
      }
      const num = Number(raw);
      if (!Number.isFinite(num)) return current.timeLimitSeconds;
      if (num <= 0) return 0; // No time limit
      return Math.round(clampNumber(num, 60, 14400, current.timeLimitSeconds || 600));
    })(),
    boundaryGraceSeconds: clampNumber(
      incoming.boundaryGraceSeconds,
      15,
      120,
      current.boundaryGraceSeconds
    ),
    disconnectGraceSeconds: clampNumber(
      incoming.disconnectGraceSeconds,
      30,
      300,
      current.disconnectGraceSeconds
    ),
    captureConfirmReadings: Math.round(
      clampNumber(incoming.captureConfirmReadings, 2, 5, current.captureConfirmReadings)
    ),
    groundLevelSafetyConfirmed:
      typeof incoming.groundLevelSafetyConfirmed === 'boolean'
        ? incoming.groundLevelSafetyConfirmed
        : current.groundLevelSafetyConfirmed,
    excludedHazardsNote:
      typeof incoming.excludedHazardsNote === 'string' && incoming.excludedHazardsNote.trim().length > 0
        ? incoming.excludedHazardsNote.trim().slice(0, 240)
        : current.excludedHazardsNote,
  };
}

function sanitizeBoundary(raw: unknown, fallback: GameBoundary): GameBoundary {
  if (!raw || typeof raw !== 'object') return fallback;
  const b = raw as Partial<GameBoundary>;
  const shape = b.shape === 'POLYGON' ? 'POLYGON' : 'CIRCLE';
  const centerLat = clampNumber(b.center?.lat, -90, 90, fallback.center.lat);
  const centerLng = clampNumber(b.center?.lng, -180, 180, fallback.center.lng);
  const radiusMeters = clampNumber(b.radiusMeters, 30, 5000, fallback.radiusMeters);
  const polygon = Array.isArray(b.polygon)
    ? b.polygon
        .filter(
          (pt): pt is { lat: number; lng: number } =>
            !!pt &&
            typeof pt === 'object' &&
            Number.isFinite(Number(pt.lat)) &&
            Number.isFinite(Number(pt.lng))
        )
        .slice(0, 32)
        .map((pt) => ({
          lat: clampNumber(pt.lat, -90, 90, centerLat),
          lng: clampNumber(pt.lng, -180, 180, centerLng),
        }))
    : [];
  const label =
    typeof b.label === 'string' && b.label.trim().length > 0
      ? b.label.trim().slice(0, 60)
      : fallback.label;

  return {
    shape,
    label,
    center: { lat: centerLat, lng: centerLng },
    radiusMeters,
    polygon,
  };
}

function send(ws: WebSocket | null, message: ServerMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Ignore transient send errors; socket close handler reconciles state
  }
}

function addNotification(
  room: GameRoom,
  type: GameNotification['type'],
  message: string,
  playerName?: string
): GameNotification {
  const note: GameNotification = {
    id: generateId('n'),
    type,
    message,
    timestamp: Date.now(),
    playerName,
  };
  room.notifications.unshift(note);
  if (room.notifications.length > MAX_NOTIFICATIONS) {
    room.notifications.length = MAX_NOTIFICATIONS;
  }
  for (const player of room.players.values()) {
    send(player.ws, { type: 'notification', notification: note });
  }
  return note;
}

function sendChatHistory(
  ws: WebSocket | null,
  room: GameRoom,
  player: ServerPlayer
): void {
  if (room.phase !== 'ACTIVE' || player.role !== 'NORMAL') return;
  send(ws, { type: 'chat:history', messages: room.chatMessages });
}

function computeCounts(room: GameRoom) {
  let activeNormal = 0;
  let capturedNormal = 0;
  let leftNormal = 0;
  let outNormal = 0;
  let connected = 0;

  for (const p of room.players.values()) {
    if (p.connection === 'CONNECTED') connected++;
    if (room.phase === 'LOBBY') continue;
    if (p.role === 'NORMAL') {
      if (p.status === 'ACTIVE') activeNormal++;
      else if (p.status === 'CAPTURED') capturedNormal++;
      else if (p.status === 'LEFT') leftNormal++;
      else if (p.status === 'OUT' || p.status === 'DISCONNECTED_OUT') outNormal++;
    }
  }

  return {
    totalPlayers: room.players.size,
    activeNormal,
    capturedNormal,
    leftNormal,
    outNormal,
    connected,
  };
}

function buildTeamLocationsFor(room: GameRoom, viewer: ServerPlayer): TeamLocationMarker[] {
  // Private Normal-Player team locations: only active Normal viewers can see
  // active Normal teammates, and the Impostor never receives any entry.
  if (room.phase !== 'ACTIVE' || viewer.role !== 'NORMAL' || viewer.status !== 'ACTIVE') {
    return [];
  }
  const markers: TeamLocationMarker[] = [];
  for (const p of room.players.values()) {
    if (p.id === viewer.id) continue;
    if (p.role !== 'NORMAL' || p.status !== 'ACTIVE' || !p.lastLocation) continue;
    markers.push({
      playerId: p.id,
      playerName: p.name,
      lat: p.lastLocation.lat,
      lng: p.lastLocation.lng,
      accuracy: Number.isFinite(p.lastLocation.accuracy) ? p.lastLocation.accuracy : 15,
      timestamp: p.lastLocation.timestamp,
    });
  }
  return markers;
}

function broadcastTeamLocations(room: GameRoom): void {
  if (room.phase !== 'ACTIVE') return;
  const activeNormals: ServerPlayer[] = [];
  for (const p of room.players.values()) {
    if (p.role === 'NORMAL' && p.status === 'ACTIVE' && p.ws !== null) {
      activeNormals.push(p);
    }
  }
  if (activeNormals.length < 2) return;
  for (const viewer of activeNormals) {
    send(viewer.ws, {
      type: 'team:locations',
      markers: buildTeamLocationsFor(room, viewer),
    });
  }
}

function buildStateForPlayer(room: GameRoom, viewer: ServerPlayer): RoomStatePayload {
  const revealAllRoles = room.phase === 'ENDED';
  const players: PlayerPublicInfo[] = Array.from(room.players.values()).map((p) => {
    const canSeeRole = revealAllRoles || p.id === viewer.id;
    return {
      id: p.id,
      name: p.name,
      isHost: p.isHost,
      connection: p.connection,
      status: p.status,
      gpsReady: p.gpsReady,
      lastAccuracyMeters: p.lastAccuracyMeters,
      batteryLevel: p.batteryLevel,
      lowBattery: p.lowBattery,
      spoofWarning: p.spoofWarning,
      rejoinRequested: p.rejoinRequested,
      isOutOfBounds: p.outOfBoundsSince !== null,
      roleRevealed: canSeeRole && p.role !== null,
      ...(canSeeRole && p.role ? { role: p.role } : {}),
      ...(p.capturedAt ? { capturedAt: p.capturedAt } : {}),
      ...(p.leftAt ? { leftAt: p.leftAt } : {}),
      ...(p.outAt ? { outAt: p.outAt } : {}),
    };
  });

  // Strict location visibility isolation:
  // Impostor sees Normal Players strictly from impostorPingSnapshot (scheduled pings)
  // Normal Players see Impostor strictly from normalPingSnapshot (scheduled pings)
  // Active Normal Players additionally share live locations only with each other.
  let pingInfo: RoomStatePayload['pings'] = {
    intervalSeconds:
      viewer.role === 'IMPOSTOR'
        ? room.settings.impostorPingIntervalSeconds
        : room.settings.normalPingIntervalSeconds,
    lastUpdatedAt: null,
    markers: [],
  };

  if (room.phase === 'ACTIVE' && viewer.status === 'ACTIVE') {
    if (viewer.role === 'IMPOSTOR') {
      pingInfo = {
        intervalSeconds: room.settings.impostorPingIntervalSeconds,
        lastUpdatedAt: room.impostorPingSnapshot.lastUpdatedAt,
        markers: room.impostorPingSnapshot.markers.filter((m) => {
          const target = room.players.get(m.playerId);
          return target && target.status === 'ACTIVE';
        }),
      };
    } else if (viewer.role === 'NORMAL') {
      pingInfo = {
        intervalSeconds: room.settings.normalPingIntervalSeconds,
        lastUpdatedAt: room.normalPingSnapshot.lastUpdatedAt,
        markers: room.normalPingSnapshot.markers,
      };
    }
  }

  return {
    roomCode: room.code,
    phase: room.phase,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    endedAt: room.endedAt,
    hostId: room.hostId,
    boundary: room.boundary,
    settings: room.settings,
    players,
    counts: computeCounts(room),
    notifications: room.notifications,
    self: {
      id: viewer.id,
      name: viewer.name,
      isHost: viewer.isHost,
      role: viewer.role,
      status: viewer.status,
      rejoinRequested: viewer.rejoinRequested,
      isOutOfBounds: viewer.outOfBoundsSince !== null,
      outOfBoundsSince: viewer.outOfBoundsSince,
      spoofFlagReason: viewer.spoofFlagReason,
    },
    pings: pingInfo,
    teamLocations: buildTeamLocationsFor(room, viewer),
    results: room.results,
    locationDataPurged: room.locationDataPurged,
  };
}

function broadcastState(room: GameRoom): void {
  for (const player of room.players.values()) {
    send(player.ws, {
      type: 'state:sync',
      state: buildStateForPlayer(room, player),
    });
  }
  schedulePersistRooms();
}

function stopRoomTimers(room: GameRoom): void {
  if (room.impostorPingTimer) {
    clearInterval(room.impostorPingTimer);
    room.impostorPingTimer = null;
  }
  if (room.normalPingTimer) {
    clearInterval(room.normalPingTimer);
    room.normalPingTimer = null;
  }
  if (room.timeLimitTimer) {
    clearTimeout(room.timeLimitTimer);
    room.timeLimitTimer = null;
  }
  for (const p of room.players.values()) {
    if (p.outOfBoundsTimer) {
      clearTimeout(p.outOfBoundsTimer);
      p.outOfBoundsTimer = null;
    }
    if (p.disconnectTimer) {
      clearTimeout(p.disconnectTimer);
      p.disconnectTimer = null;
    }
  }
}

function purgeTemporaryLocationData(room: GameRoom): void {
  for (const p of room.players.values()) {
    p.lastLocation = null;
    p.lastAccuracyMeters = null;
    p.outOfBoundsSince = null;
    p.spoofFlagReason = null;
    p.consecutiveIdenticalFixes = 0;
  }
  room.captureStreaks.clear();
  room.impostorPingSnapshot = { lastUpdatedAt: null, markers: [] };
  room.normalPingSnapshot = { lastUpdatedAt: null, markers: [] };
  room.chatMessages = [];
  room.locationDataPurged = true;
}

function endGame(room: GameRoom, winner: WinnerTeam, reason: string): void {
  if (room.phase === 'ENDED') return;
  room.phase = 'ENDED';
  room.endedAt = Date.now();
  stopRoomTimers(room);

  const impostor = room.impostorId ? room.players.get(room.impostorId) : undefined;
  let capturedCount = 0;
  let leftCount = 0;
  let outCount = 0;
  let survivorsCount = 0;

  const summaryPlayers = Array.from(room.players.values()).map((p) => {
    const role: PlayerRole = p.role ?? 'NORMAL';
    if (role === 'NORMAL') {
      if (p.status === 'CAPTURED') capturedCount++;
      else if (p.status === 'LEFT') leftCount++;
      else if (p.status === 'OUT' || p.status === 'DISCONNECTED_OUT') outCount++;
      else if (p.status === 'ACTIVE') survivorsCount++;
    }
    return {
      id: p.id,
      name: p.name,
      role,
      status: p.status,
      isHost: p.isHost,
    };
  });

  room.results = {
    winner,
    reason,
    endedAt: room.endedAt,
    startedAt: room.startedAt,
    impostorName: impostor?.name ?? 'Unknown',
    impostorId: impostor?.id ?? '',
    capturedCount,
    leftCount,
    outCount,
    survivorsCount,
    players: summaryPlayers,
  };

  // Delete all temporary GPS coordinates immediately after game ends
  purgeTemporaryLocationData(room);

  addNotification(room, 'GAME_END', reason);
  broadcastState(room);

  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  room.cleanupTimer = setTimeout(() => {
    rooms.delete(room.code);
    schedulePersistRooms();
  }, ENDED_ROOM_TTL_MS);
  schedulePersistRooms(true);
}

function checkWinConditions(room: GameRoom): void {
  if (room.phase !== 'ACTIVE') return;
  const impostor = room.impostorId ? room.players.get(room.impostorId) : undefined;

  if (!impostor || impostor.status === 'LEFT' || impostor.status === 'OUT' || impostor.status === 'DISCONNECTED_OUT') {
    const reason =
      impostor?.status === 'LEFT'
        ? `Impostor ${impostor.name} left the game. Remaining Normal Players win.`
        : impostor?.status === 'OUT'
        ? `Impostor ${impostor.name} stepped outside the boundary and was eliminated. Normal Players win.`
        : 'Impostor disconnected permanently. Remaining Normal Players win.';
    endGame(room, 'NORMAL', reason);
    return;
  }

  let activeNormals = 0;
  for (const p of room.players.values()) {
    if (p.role === 'NORMAL' && p.status === 'ACTIVE') {
      activeNormals++;
    }
  }

  if (activeNormals === 0) {
    endGame(
      room,
      'IMPOSTOR',
      `All Normal Players have been captured or eliminated. Impostor ${impostor.name} wins.`
    );
  }
}

function refreshImpostorPingSnapshot(room: GameRoom): void {
  if (room.phase !== 'ACTIVE') return;
  const now = Date.now();
  const markers: PublicPingMarker[] = [];

  for (const p of room.players.values()) {
    if (p.role === 'NORMAL' && p.status === 'ACTIVE' && p.lastLocation) {
      markers.push({
        playerId: p.id,
        playerName: p.name,
        roleHint: 'TARGET',
        lat: approximateCoord(p.lastLocation.lat),
        lng: approximateCoord(p.lastLocation.lng),
        approximateRadiusMeters: Math.max(12, Math.min(30, p.lastLocation.accuracy || 15)),
        timestamp: now,
      });
    }
  }

  room.impostorPingSnapshot = { lastUpdatedAt: now, markers };

  const impostor = room.impostorId ? room.players.get(room.impostorId) : undefined;
  if (impostor) {
    send(impostor.ws, {
      type: 'state:sync',
      state: buildStateForPlayer(room, impostor),
    });
  }
}

function refreshNormalPingSnapshot(room: GameRoom): void {
  if (room.phase !== 'ACTIVE') return;
  const now = Date.now();
  const impostor = room.impostorId ? room.players.get(room.impostorId) : undefined;
  const markers: PublicPingMarker[] = [];

  if (impostor && impostor.status === 'ACTIVE' && impostor.lastLocation) {
    markers.push({
      playerId: 'impostor-ping',
      playerName: 'Impostor',
      roleHint: 'IMPOSTOR',
      lat: approximateCoord(impostor.lastLocation.lat),
      lng: approximateCoord(impostor.lastLocation.lng),
      approximateRadiusMeters: Math.max(15, Math.min(35, impostor.lastLocation.accuracy || 18)),
      timestamp: now,
    });
  }

  room.normalPingSnapshot = { lastUpdatedAt: now, markers };

  for (const p of room.players.values()) {
    if (p.role === 'NORMAL' && p.status === 'ACTIVE') {
      send(p.ws, {
        type: 'state:sync',
        state: buildStateForPlayer(room, p),
      });
    }
  }
}

function checkTimeLimit(room: GameRoom): void {
  if (room.phase !== 'ACTIVE' || room.startedAt === null) return;
  const limitSeconds = room.settings.timeLimitSeconds;
  if (!Number.isFinite(limitSeconds) || limitSeconds <= 0) return;
  if (Date.now() < room.startedAt + limitSeconds * 1000) return;

  let activeNormals = 0;
  for (const p of room.players.values()) {
    if (p.role === 'NORMAL' && p.status === 'ACTIVE') activeNormals++;
  }
  if (activeNormals > 0) {
    endGame(
      room,
      'NORMAL',
      `Time limit of ${formatTimeLimitLabel(limitSeconds)} reached. ${activeNormals} surviving Normal Player${
        activeNormals === 1 ? ' wins' : 's win'
      }.`
    );
  } else {
    const impostor = room.impostorId ? room.players.get(room.impostorId) : undefined;
    const name = impostor?.name ?? 'Impostor';
    endGame(
      room,
      'IMPOSTOR',
      `Time limit of ${formatTimeLimitLabel(limitSeconds)} reached with no active Normal Players left. Impostor ${name} wins.`
    );
  }
}

function scheduleTimeLimitTimer(room: GameRoom): void {
  if (room.timeLimitTimer) {
    clearTimeout(room.timeLimitTimer);
    room.timeLimitTimer = null;
  }
  if (room.phase !== 'ACTIVE' || room.startedAt === null) return;
  const limitSeconds = room.settings.timeLimitSeconds;
  if (!Number.isFinite(limitSeconds) || limitSeconds <= 0) return;
  const remainingMs = room.startedAt + limitSeconds * 1000 - Date.now();
  if (remainingMs <= 0) {
    checkTimeLimit(room);
    return;
  }
  room.timeLimitTimer = setTimeout(() => {
    room.timeLimitTimer = null;
    processDuePings(room);
  }, remainingMs);
}

// Timers on serverless platforms can be paused while an instance is frozen
// (e.g. between WebSocket connections). Re-check the absolute schedule whenever
// a room message arrives so scheduled pings never get skipped or drift.
function processDuePings(room: GameRoom): void {
  if (room.phase !== 'ACTIVE' || room.startedAt === null) return;
  // Round time limit is also evaluated lazily on every message/tick so it still
  // expires if a serverless instance was briefly frozen.
  checkTimeLimit(room);
  if (room.phase !== 'ACTIVE') return;
  const now = Date.now();
  const impostorIntervalMs = Math.max(5, room.settings.impostorPingIntervalSeconds) * 1000;
  const normalIntervalMs = Math.max(5, room.settings.normalPingIntervalSeconds) * 1000;

  // Freshly hydrated rooms have no GPS readings yet (coordinates are never
  // persisted). Wait briefly for connected players to report their first fix
  // so the first post-hydration ping isn't missing markers.
  if (room.hydratedAt !== null && now - room.hydratedAt < 6000) {
    let waiting = false;
    for (const p of room.players.values()) {
      if (p.ws !== null && p.status === 'ACTIVE' && !p.lastLocation) {
        waiting = true;
        break;
      }
    }
    if (waiting) return;
  }

  const impostorDueAt =
    (room.impostorPingSnapshot.lastUpdatedAt ?? room.startedAt) + impostorIntervalMs;
  if (now >= impostorDueAt) {
    refreshImpostorPingSnapshot(room);
  }

  const normalDueAt =
    (room.normalPingSnapshot.lastUpdatedAt ?? room.startedAt) + normalIntervalMs;
  if (now >= normalDueAt) {
    refreshNormalPingSnapshot(room);
  }
}

function startPingSchedulers(room: GameRoom): void {
  stopRoomTimers(room);
  const impostorMs = Math.max(5, room.settings.impostorPingIntervalSeconds) * 1000;
  const normalMs = Math.max(5, room.settings.normalPingIntervalSeconds) * 1000;

  // Strictly enforce scheduled intervals — no live visibility outside these ticks
  room.impostorPingTimer = setInterval(() => {
    processDuePings(room);
  }, impostorMs);

  room.normalPingTimer = setInterval(() => {
    processDuePings(room);
  }, normalMs);

  scheduleTimeLimitTimer(room);
}

function evaluateAntiSpoofing(
  player: ServerPlayer,
  incoming: LocationSnapshot,
  speedHint?: number | null,
  mockedHint?: boolean
): string | null {
  if (mockedHint === true) {
    return 'Mock location provider detected by device.';
  }
  if (!Number.isFinite(incoming.accuracy) || incoming.accuracy <= 0) {
    return 'Suspicious zero or invalid GPS accuracy value.';
  }
  if (incoming.accuracy > 250) {
    return null; // Poor signal, not necessarily spoofing (still rejected for capture)
  }
  const now = Date.now();
  if (Math.abs(incoming.timestamp - now) > 120_000) {
    return 'Location timestamp drift exceeds safe bounds.';
  }
  if (player.lastLocation) {
    const prevAccuracy = Number.isFinite(player.lastLocation.accuracy)
      ? player.lastLocation.accuracy
      : 0;
    // Coarse network/IP fixes can be far off. Comparing them against a precise
    // GPS fix would look like a huge jump and trigger false spoof flags, so
    // movement plausibility is only enforced between two reliable fixes.
    const bothReliable =
      prevAccuracy > 0 && prevAccuracy <= 100 && incoming.accuracy <= 100;
    const dtSec = (incoming.timestamp - player.lastLocation.timestamp) / 1000;
    const dist = haversineMeters(player.lastLocation, incoming);
    if (bothReliable && dtSec > 0.25) {
      const calculatedSpeed = dist / dtSec;
      if (calculatedSpeed > MAX_PLAUSIBLE_SPEED_MPS && dist > 30) {
        return `Unrealistic movement jump detected (${Math.round(calculatedSpeed)} m/s).`;
      }
    }
    if (bothReliable && dist === 0 && speedHint && speedHint > 2) {
      player.consecutiveIdenticalFixes += 1;
      if (player.consecutiveIdenticalFixes >= 4) {
        return 'Frozen coordinates while reporting movement speed.';
      }
    } else {
      player.consecutiveIdenticalFixes = 0;
    }
  }
  return null;
}

function evaluateBoundary(room: GameRoom, player: ServerPlayer, loc: LocationSnapshot): void {
  if (room.phase !== 'ACTIVE' || player.status !== 'ACTIVE') return;
  const inside = isInsideBoundary(loc, room.boundary);

  if (inside) {
    if (player.outOfBoundsSince !== null) {
      player.outOfBoundsSince = null;
      if (player.outOfBoundsTimer) {
        clearTimeout(player.outOfBoundsTimer);
        player.outOfBoundsTimer = null;
      }
      send(player.ws, { type: 'boundary:cleared' });
      broadcastState(room);
    }
    return;
  }

  // Only start boundary elimination timer when GPS accuracy is reasonably reliable
  if (loc.accuracy > Math.max(35, room.settings.maxCaptureAccuracyMeters + 10)) {
    return;
  }

  const distOutside = Math.round(distanceOutsideBoundaryMeters(loc, room.boundary));
  if (player.outOfBoundsSince === null) {
    const now = Date.now();
    player.outOfBoundsSince = now;
    send(player.ws, {
      type: 'boundary:warning',
      message: `You are outside the permitted area (${distOutside}m beyond boundary). Return inside within ${room.settings.boundaryGraceSeconds} seconds to avoid elimination.`,
      distanceOutsideMeters: distOutside,
      graceSeconds: room.settings.boundaryGraceSeconds,
      outOfBoundsSince: now,
    });
    broadcastState(room);

    player.outOfBoundsTimer = setTimeout(() => {
      if (room.phase !== 'ACTIVE' || player.status !== 'ACTIVE') return;
      if (player.outOfBoundsSince !== null) {
        player.status = 'OUT';
        player.outAt = Date.now();
        player.outOfBoundsSince = null;
        player.lastLocation = null;
        player.outOfBoundsTimer = null;
        addNotification(
          room,
          'BOUNDARY_OUT',
          `Player ${player.name} was marked OUT for remaining outside the permitted area.`,
          player.name
        );
        broadcastState(room);
        checkWinConditions(room);
      }
    }, room.settings.boundaryGraceSeconds * 1000);
  }
}

function evaluateCaptures(room: GameRoom): void {
  if (room.phase !== 'ACTIVE' || !room.impostorId) return;
  const impostor = room.players.get(room.impostorId);
  if (
    !impostor ||
    impostor.status !== 'ACTIVE' ||
    !impostor.lastLocation ||
    impostor.spoofWarning
  ) {
    return;
  }

  const maxAcc = room.settings.maxCaptureAccuracyMeters;
  if (impostor.lastLocation.accuracy > maxAcc) return;
  const now = Date.now();

  for (const target of room.players.values()) {
    if (
      target.role !== 'NORMAL' ||
      target.status !== 'ACTIVE' ||
      !target.lastLocation ||
      target.spoofWarning
    ) {
      continue;
    }

    // Require fresh readings from both devices and acceptable GPS accuracy
    if (
      target.lastLocation.accuracy > maxAcc ||
      now - target.lastLocation.timestamp > 20_000 ||
      now - impostor.lastLocation.timestamp > 20_000
    ) {
      continue;
    }

    const distance = haversineMeters(impostor.lastLocation, target.lastLocation);
    if (distance <= room.settings.captureRadiusMeters) {
      const existing = room.captureStreaks.get(target.id);
      if (existing && now - existing.lastSeenAt <= CAPTURE_STREAK_RESET_MS) {
        existing.count += 1;
        existing.lastSeenAt = now;
      } else {
        room.captureStreaks.set(target.id, { count: 1, lastSeenAt: now });
      }

      const streak = room.captureStreaks.get(target.id)!;
      if (streak.count >= room.settings.captureConfirmReadings) {
        target.status = 'CAPTURED';
        target.capturedAt = now;
        target.lastLocation = null;
        target.outOfBoundsSince = null;
        if (target.outOfBoundsTimer) {
          clearTimeout(target.outOfBoundsTimer);
          target.outOfBoundsTimer = null;
        }
        room.captureStreaks.delete(target.id);

        // Remove captured player from Impostor snapshot immediately
        room.impostorPingSnapshot.markers = room.impostorPingSnapshot.markers.filter(
          (m) => m.playerId !== target.id
        );

        addNotification(
          room,
          'CAPTURE',
          `Player ${target.name} has been captured by the Impostor.`,
          target.name
        );
        broadcastState(room);
        checkWinConditions(room);
        if (room.phase !== 'ACTIVE') return;
      }
    } else {
      room.captureStreaks.delete(target.id);
    }
  }
}

function armPlayerDisconnectTimer(room: GameRoom, player: ServerPlayer): void {
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  player.disconnectTimer = setTimeout(() => {
    if (player.ws !== null) return;
    player.connection = 'OFFLINE';
    player.disconnectTimer = null;

    if (room.phase === 'ACTIVE' && player.status === 'ACTIVE') {
      player.status = 'DISCONNECTED_OUT';
      player.lastLocation = null;
      addNotification(
        room,
        'DISCONNECT',
        `Player ${player.name} disconnected permanently.`,
        player.name
      );
      broadcastState(room);
      checkWinConditions(room);
    } else {
      broadcastState(room);
    }
  }, room.settings.disconnectGraceSeconds * 1000);
}

function handleDisconnect(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const player = room.players.get(meta.playerId);
  if (!player || player.ws !== ws) return;

  player.ws = null;
  player.disconnectedAt = Date.now();

  if (room.phase === 'ENDED') {
    player.connection = 'OFFLINE';
    broadcastState(room);
    return;
  }

  player.connection = 'RECONNECTING';
  addNotification(
    room,
    'DISCONNECT',
    `Player ${player.name} lost connection. Waiting for reconnection.`,
    player.name
  );
  broadcastState(room);

  armPlayerDisconnectTimer(room, player);
}

async function handleMessage(ws: WebSocket, rawData: string): Promise<void> {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(rawData) as ClientMessage;
  } catch {
    send(ws, { type: 'error', code: 'BAD_JSON', message: 'Invalid message format.' });
    return;
  }

  if (msg.type === 'ping') {
    // Use the heartbeat to evaluate lazy tickers (ping schedule + time limit)
    // even if serverless timers were paused while the instance was frozen.
    const meta = socketMeta.get(ws);
    if (meta) {
      const room = rooms.get(meta.roomCode);
      if (room && room.phase === 'ACTIVE') processDuePings(room);
    }
    send(ws, { type: 'pong', serverTime: Date.now() });
    return;
  }

  // A reconnect/join may land on a fresh instance. Pull the latest snapshot
  // from durable storage before deciding that a room does not exist.
  if (
    (msg.type === 'room:join' ||
      msg.type === 'room:reconnect' ||
      msg.type === 'room:rejoin_request') &&
    !rooms.get(extractRoomCode(msg.roomCode))
  ) {
    await refreshRoomsFromStore();
  }

  if (msg.type === 'room:create') {
    const code = generateRoomCode();
    const playerId = generateId('p');
    const sessionToken = generateToken();
    const playerName = sanitizeName(msg.playerName);
    const boundary = sanitizeBoundary(msg.boundary, DEFAULT_BOUNDARY);
    const settings = sanitizeSettings(DEFAULT_SETTINGS, msg.settings);

    const host: ServerPlayer = {
      id: playerId,
      sessionToken,
      name: playerName,
      isHost: true,
      connection: 'CONNECTED',
      status: 'ACTIVE',
      role: null,
      gpsReady: false,
      lastAccuracyMeters: null,
      batteryLevel: null,
      lowBattery: false,
      rejoinRequested: false,
      ws,
      disconnectedAt: null,
      disconnectTimer: null,
      lastLocation: null,
      spoofWarning: false,
      spoofFlagReason: null,
      consecutiveIdenticalFixes: 0,
      outOfBoundsSince: null,
      outOfBoundsTimer: null,
    };

    const room: GameRoom = {
      code,
      phase: 'LOBBY',
      createdAt: Date.now(),
      startedAt: null,
      endedAt: null,
      hostId: playerId,
      impostorId: null,
      boundary,
      settings,
      players: new Map([[playerId, host]]),
      notifications: [],
      chatMessages: [],
      captureStreaks: new Map(),
      impostorPingSnapshot: { lastUpdatedAt: null, markers: [] },
      normalPingSnapshot: { lastUpdatedAt: null, markers: [] },
      impostorPingTimer: null,
      normalPingTimer: null,
      timeLimitTimer: null,
      results: null,
      locationDataPurged: false,
      cleanupTimer: null,
      hydratedAt: null,
    };

    rooms.set(code, room);
    socketMeta.set(ws, { roomCode: code, playerId });
    addNotification(room, 'SYSTEM', `${playerName} created room ${code}.`, playerName);
    schedulePersistRooms(true);

    send(ws, {
      type: 'session:created',
      roomCode: code,
      playerId,
      sessionToken,
      state: buildStateForPlayer(room, host),
    });
    return;
  }

  if (msg.type === 'room:join') {
    const code = extractRoomCode(msg.roomCode);
    const room = rooms.get(code);
    if (!room) {
      send(ws, {
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: code
          ? `Room ${code} was not found. Make sure you are on the exact same app URL as the Host.`
          : 'Please enter a valid 6-character room code.',
      });
      return;
    }

    // Attempt session token reconnect first
    if (msg.sessionToken) {
      const existing = Array.from(room.players.values()).find(
        (p) => p.sessionToken === msg.sessionToken
      );
      if (existing) {
        if (existing.status === 'LEFT' && room.phase === 'ACTIVE') {
          send(ws, {
            type: 'rejoin:denied',
            message: 'You left this active session. Request Host authorization to rejoin.',
          });
          return;
        }
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = null;
        }
        existing.ws = ws;
        existing.connection = 'CONNECTED';
        existing.disconnectedAt = null;
        socketMeta.set(ws, { roomCode: code, playerId: existing.id });
        send(ws, {
          type: 'session:joined',
          roomCode: code,
          playerId: existing.id,
          sessionToken: existing.sessionToken,
          state: buildStateForPlayer(room, existing),
        });
        sendChatHistory(ws, room, existing);
        addNotification(room, 'RECONNECT', `Player ${existing.name} reconnected.`, existing.name);
        broadcastState(room);
        return;
      }
    }

    if (room.phase !== 'LOBBY') {
      send(ws, {
        type: 'error',
        code: 'GAME_IN_PROGRESS',
        message: 'This game has already started. New players cannot join mid-session.',
      });
      return;
    }

    if (room.players.size >= 24) {
      send(ws, { type: 'error', code: 'ROOM_FULL', message: 'Room is full (24 players max).' });
      return;
    }

    const playerName = sanitizeName(msg.playerName);
    const duplicate = Array.from(room.players.values()).find(
      (p) => p.name.toLowerCase() === playerName.toLowerCase()
    );
    const finalName = duplicate ? `${playerName} ${room.players.size + 1}` : playerName;

    const playerId = generateId('p');
    const sessionToken = generateToken();
    const player: ServerPlayer = {
      id: playerId,
      sessionToken,
      name: finalName,
      isHost: false,
      connection: 'CONNECTED',
      status: 'ACTIVE',
      role: null,
      gpsReady: false,
      lastAccuracyMeters: null,
      batteryLevel: null,
      lowBattery: false,
      rejoinRequested: false,
      ws,
      disconnectedAt: null,
      disconnectTimer: null,
      lastLocation: null,
      spoofWarning: false,
      spoofFlagReason: null,
      consecutiveIdenticalFixes: 0,
      outOfBoundsSince: null,
      outOfBoundsTimer: null,
    };

    room.players.set(playerId, player);
    socketMeta.set(ws, { roomCode: code, playerId });

    send(ws, {
      type: 'session:joined',
      roomCode: code,
      playerId,
      sessionToken,
      state: buildStateForPlayer(room, player),
    });
    addNotification(room, 'SYSTEM', `Player ${finalName} joined the lobby.`, finalName);
    broadcastState(room);
    return;
  }

  if (msg.type === 'room:reconnect') {
    const code = extractRoomCode(msg.roomCode);
    const room = rooms.get(code);
    if (!room) {
      send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Previous room no longer exists.' });
      return;
    }
    const existing = Array.from(room.players.values()).find(
      (p) => p.sessionToken === msg.sessionToken
    );
    if (!existing) {
      send(ws, { type: 'error', code: 'SESSION_EXPIRED', message: 'Session token not found.' });
      return;
    }
    if (existing.disconnectTimer) {
      clearTimeout(existing.disconnectTimer);
      existing.disconnectTimer = null;
    }
    existing.ws = ws;
    existing.connection = 'CONNECTED';
    existing.disconnectedAt = null;
    socketMeta.set(ws, { roomCode: code, playerId: existing.id });
    processDuePings(room);

    send(ws, {
      type: 'session:joined',
      roomCode: code,
      playerId: existing.id,
      sessionToken: existing.sessionToken,
      state: buildStateForPlayer(room, existing),
    });
    sendChatHistory(ws, room, existing);
    if (room.phase !== 'ENDED') {
      addNotification(room, 'RECONNECT', `Player ${existing.name} reconnected.`, existing.name);
    }
    broadcastState(room);
    return;
  }

  if (msg.type === 'room:rejoin_request') {
    const code = extractRoomCode(msg.roomCode);
    const room = rooms.get(code);
    if (!room) return;
    const player = Array.from(room.players.values()).find(
      (p) => p.sessionToken === msg.sessionToken
    );
    if (!player || player.status !== 'LEFT' || room.phase !== 'ACTIVE') return;
    player.rejoinRequested = true;
    player.ws = ws;
    socketMeta.set(ws, { roomCode: code, playerId: player.id });
    addNotification(
      room,
      'SYSTEM',
      `Player ${player.name} requested Host authorization to rejoin.`,
      player.name
    );
    broadcastState(room);
    return;
  }

  // All remaining events require an authenticated socket attached to a room
  const meta = socketMeta.get(ws);
  if (!meta) {
    send(ws, { type: 'error', code: 'NOT_IN_ROOM', message: 'Not connected to a game room.' });
    return;
  }
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const player = room.players.get(meta.playerId);
  if (!player) return;

  switch (msg.type) {
    case 'host:update_boundary': {
      if (!player.isHost || room.phase !== 'LOBBY') return;
      room.boundary = sanitizeBoundary(msg.boundary, room.boundary);
      broadcastState(room);
      return;
    }

    case 'host:update_settings': {
      if (!player.isHost || room.phase !== 'LOBBY') return;
      room.settings = sanitizeSettings(room.settings, msg.settings);
      broadcastState(room);
      return;
    }

    case 'host:authorize_rejoin': {
      if (!player.isHost || room.phase !== 'ACTIVE') return;
      const target = room.players.get(msg.targetPlayerId);
      if (!target || target.status !== 'LEFT') return;
      target.rejoinRequested = false;
      if (msg.approve) {
        target.status = 'ACTIVE';
        target.leftAt = undefined;
        sendChatHistory(target.ws, room, target);
        addNotification(
          room,
          'RECONNECT',
          `Host authorized ${target.name} to rejoin the active game.`,
          target.name
        );
      } else {
        send(target.ws, {
          type: 'rejoin:denied',
          message: 'Host declined your request to rejoin this session.',
        });
      }
      broadcastState(room);
      return;
    }

    case 'host:start_game': {
      if (!player.isHost || room.phase !== 'LOBBY') return;
      if (room.players.size < 2) {
        send(ws, {
          type: 'error',
          code: 'NOT_ENOUGH_PLAYERS',
          message: 'At least 2 connected players are required to start.',
        });
        return;
      }
      if (!room.settings.groundLevelSafetyConfirmed) {
        send(ws, {
          type: 'error',
          code: 'SAFETY_UNCONFIRMED',
          message: 'Confirm the ground-level safety boundary rules before starting.',
        });
        return;
      }

      // Assign exactly one random Impostor using cryptographically strong randomInt
      const playerList = Array.from(room.players.values());
      const impostorIdx = crypto.randomInt(0, playerList.length);
      const impostor = playerList[impostorIdx];
      room.impostorId = impostor.id;
      room.phase = 'ACTIVE';
      room.startedAt = Date.now();
      room.locationDataPurged = false;
      room.chatMessages = [];
      room.impostorPingSnapshot = { lastUpdatedAt: null, markers: [] };
      room.normalPingSnapshot = { lastUpdatedAt: null, markers: [] };

      for (const p of playerList) {
        p.status = 'ACTIVE';
        p.role = p.id === impostor.id ? 'IMPOSTOR' : 'NORMAL';
        p.lastLocation = null;
        p.outOfBoundsSince = null;
        p.spoofWarning = false;
        p.spoofFlagReason = null;
        p.chatTimestamps = [];
      }

      const timeLimitLabel =
        room.settings.timeLimitSeconds > 0
          ? `Time limit ${formatTimeLimitLabel(room.settings.timeLimitSeconds)}.`
          : 'No time limit.';
      addNotification(
        room,
        'SYSTEM',
        `Game started with ${playerList.length} players. ${timeLimitLabel} Stay on ground level.`
      );
      startPingSchedulers(room);
      broadcastState(room);
      return;
    }

    case 'host:end_game': {
      if (!player.isHost || room.phase === 'ENDED') return;
      if (room.phase === 'LOBBY') {
        endGame(room, 'NONE', 'Host closed the lobby before the game began.');
      } else {
        endGame(room, 'NONE', `Host ${player.name} ended the game session.`);
      }
      return;
    }

    case 'player:gps_ready': {
      const nextReady = Boolean(msg.ready);
      const nextAccuracy =
        typeof msg.accuracy === 'number' && Number.isFinite(msg.accuracy)
          ? Math.round(msg.accuracy)
          : null;
      if (player.gpsReady === nextReady && player.lastAccuracyMeters === nextAccuracy) {
        return;
      }
      player.gpsReady = nextReady;
      player.lastAccuracyMeters = nextAccuracy;
      broadcastState(room);
      return;
    }

    case 'player:battery': {
      if (typeof msg.level === 'number' && Number.isFinite(msg.level)) {
        const nextLevel = Math.max(0, Math.min(100, Math.round(msg.level)));
        const nextLow = Boolean(msg.low) || nextLevel <= 20;
        if (player.batteryLevel === nextLevel && player.lowBattery === nextLow) {
          return;
        }
        player.batteryLevel = nextLevel;
        player.lowBattery = nextLow;
        broadcastState(room);
      }
      return;
    }

    case 'player:location': {
      // Only collect and process location during an ACTIVE game for ACTIVE players
      if (room.phase !== 'ACTIVE' || player.status !== 'ACTIVE') return;
      const lat = Number(msg.lat);
      const lng = Number(msg.lng);
      const accuracy = Number(msg.accuracy);
      const timestamp = Number(msg.timestamp) || Date.now();
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return;
      }

      const incoming: LocationSnapshot = { lat, lng, accuracy, timestamp };
      const spoofReason = evaluateAntiSpoofing(player, incoming, msg.speed, msg.mocked);

      const prevAcc = player.lastAccuracyMeters;
      const roundedAcc = Number.isFinite(accuracy) ? Math.round(accuracy) : null;
      player.lastAccuracyMeters = roundedAcc;

      if (spoofReason) {
        player.spoofWarning = true;
        player.spoofFlagReason = spoofReason;
        send(ws, { type: 'spoof:warning', reason: spoofReason });
        broadcastState(room);
        return;
      }

      if (player.spoofWarning) {
        player.spoofWarning = false;
        player.spoofFlagReason = null;
      }

      player.lastLocation = incoming;
      evaluateBoundary(room, player, incoming);
      evaluateCaptures(room);
      processDuePings(room);
      // Share active Normal Players' live positions with their Normal teammates only.
      if (room.phase === 'ACTIVE' && player.role === 'NORMAL') {
        broadcastTeamLocations(room);
      }

      // Keep Player Status screen's GPS accuracy indicator fresh without broadcasting coordinates
      const nowMs = Date.now();
      const accChanged =
        prevAcc === null ||
        (roundedAcc !== null && Math.abs(roundedAcc - prevAcc) >= 5);
      if (
        accChanged &&
        (!player.lastAccuracyBroadcastAt || nowMs - player.lastAccuracyBroadcastAt >= 8000)
      ) {
        player.lastAccuracyBroadcastAt = nowMs;
        broadcastState(room);
      }
      return;
    }

    case 'room:leave_lobby': {
      if (room.phase !== 'LOBBY' || player.isHost) return;
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }
      room.players.delete(player.id);
      socketMeta.delete(ws);
      addNotification(room, 'SYSTEM', `${player.name} left the lobby.`, player.name);
      broadcastState(room);
      return;
    }

    case 'player:leave_game': {
      if (room.phase !== 'ACTIVE' || player.status !== 'ACTIVE') return;
      player.status = 'LEFT';
      player.leftAt = Date.now();
      player.lastLocation = null;
      player.outOfBoundsSince = null;
      if (player.outOfBoundsTimer) {
        clearTimeout(player.outOfBoundsTimer);
        player.outOfBoundsTimer = null;
      }
      room.captureStreaks.delete(player.id);
      room.impostorPingSnapshot.markers = room.impostorPingSnapshot.markers.filter(
        (m) => m.playerId !== player.id
      );

      addNotification(
        room,
        'LEAVE',
        `Player ${player.name} has left the game.`,
        player.name
      );
      broadcastState(room);
      checkWinConditions(room);
      return;
    }

    case 'chat:send': {
      // Private Normal-Player team chat. The Impostor can neither read nor send.
      if (room.phase !== 'ACTIVE') return;
      if (player.role !== 'NORMAL') return;
      if (player.status !== 'ACTIVE') return;
      const rawText = typeof msg.text === 'string' ? msg.text : '';
      const text = rawText.replace(/\s+/g, ' ').trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
      if (!text) return;

      const now = Date.now();
      const recent = (player.chatTimestamps ?? []).filter(
        (t) => now - t < CHAT_RATE_WINDOW_MS
      );
      if (recent.length >= CHAT_RATE_MAX_MESSAGES) {
        send(ws, {
          type: 'error',
          code: 'CHAT_RATE_LIMIT',
          message: 'You are sending messages too quickly. Please wait a moment.',
        });
        return;
      }
      recent.push(now);
      player.chatTimestamps = recent;

      const chatMessage: ChatMessage = {
        id: generateId('c'),
        playerId: player.id,
        playerName: player.name,
        text,
        timestamp: now,
      };
      room.chatMessages.push(chatMessage);
      if (room.chatMessages.length > MAX_CHAT_HISTORY) {
        room.chatMessages.splice(0, room.chatMessages.length - MAX_CHAT_HISTORY);
      }
      // Fan out strictly to Normal Players; never expose this channel to the Impostor.
      for (const p of room.players.values()) {
        if (p.role !== 'NORMAL') continue;
        send(p.ws, { type: 'chat:message', message: chatMessage });
      }
      return;
    }
  }
}

function getLocalIPv4Addresses(): string[] {
  const results: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const net of entries) {
      if (
        net.family === 'IPv4' &&
        !net.internal &&
        // Exclude link-local / cloud metadata addresses (169.254.x.x)
        !net.address.startsWith('169.254.')
      ) {
        results.push(net.address);
      }
    }
  }
  return results;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (h.startsWith('192.168.') || h.startsWith('10.')) return true;
  const m = h.match(/^172\.(\d{1,3})\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

async function createAppServer(): Promise<http.Server> {
  await loadPersistedRooms();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      activeRooms: rooms.size,
      storage: STORAGE_KIND,
      instanceId: INSTANCE_ID,
      timestamp: Date.now(),
    });
  });

  app.get('/api/rooms/:code', async (req, res) => {
    const code = extractRoomCode(req.params.code);
    if (code.length !== 6) {
      res.status(400).json({ exists: false, code: 'INVALID_CODE', message: 'Room code must be 6 characters.' });
      return;
    }
    if (!rooms.get(code)) {
      await refreshRoomsFromStore();
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({
        exists: false,
        roomCode: code,
        code: 'ROOM_NOT_FOUND',
        message: `Room ${code} was not found on this server.`,
      });
      return;
    }
    res.json({
      exists: true,
      roomCode: room.code,
      phase: room.phase,
      playerCount: room.players.size,
      maxPlayers: 24,
      boundaryLabel: room.boundary.label,
    });
  });

  app.get('/api/network', (req, res) => {
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const hostHeader = forwardedHost || req.get('host') || '';
    const hostname = hostHeader.replace(/:\d+$/, '');
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const isLocalRequest = isPrivateOrLocalHostname(hostname);

    const addresses = isLocalRequest ? getLocalIPv4Addresses() : [];
    const publicOrigin = hostHeader ? `${proto}://${hostHeader}` : '';
    const joinUrls = isLocalRequest
      ? addresses.map((ip) => `http://${ip}:${PORT}`)
      : publicOrigin
      ? [publicOrigin]
      : [];

    res.json({
      port: PORT,
      addresses,
      publicOrigin,
      joinUrls,
    });
  });

  const server = http.createServer(app);
  // On Vercel the request may arrive with its original path (/ws) or the
  // rewritten destination path, so accept any upgrade routed to this function.
  const wss = new WebSocketServer(IS_VERCEL ? { server } : { server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      const raw = data.toString();
      // Messages from one socket are handled sequentially so an async storage
      // hydration can never reorder them.
      const previous = messageQueues.get(ws) ?? Promise.resolve();
      const next = previous
        .then(() => handleMessage(ws, raw))
        .catch((err) => console.warn('Message handling failed:', err));
      messageQueues.set(ws, next);
    });
    ws.on('close', () => {
      handleDisconnect(ws);
    });
    ws.on('error', () => {
      handleDisconnect(ws);
    });
  });

  // On Vercel, static assets are served by the platform CDN and every
  // /api/* and /ws request is rewritten to this function (see vercel.json).
  if (!IS_VERCEL) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return server;
}

// Vercel exports the HTTP server directly from api/index.ts (see file there).
// Locally (or on any long-running host) we listen ourselves.
if (!IS_VERCEL) {
  createAppServer()
    .then((server) => {
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`Sector Zero server running on http://localhost:${PORT}`);
        const ips = getLocalIPv4Addresses();
        if (ips.length > 0) {
          console.log(`Local Wi-Fi join URLs: ${ips.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
        }
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

export { createAppServer };
