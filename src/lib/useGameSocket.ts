import { useCallback, useEffect, useRef, useState } from 'react';
import {
  extractRoomCode,
  type ChatMessage,
  type ClientMessage,
  type GameBoundary,
  type GameNotification,
  type GameSettings,
  type RoomStatePayload,
  type ServerMessage,
} from '../shared/types.ts';
import { loadSession, saveSession, type SavedSession } from './storage.ts';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface BoundaryWarningState {
  message: string;
  distanceOutsideMeters: number;
  graceSeconds: number;
  outOfBoundsSince: number;
}

interface UseGameSocketOptions {
  skipAutoReconnect?: boolean;
  onNotification?: (note: GameNotification) => void;
  onError?: (message: string) => void;
  onRejoinDenied?: (message: string) => void;
}

export function useGameSocket(options: UseGameSocketOptions = {}) {
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('connecting');
  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [boundaryWarning, setBoundaryWarning] = useState<BoundaryWarningState | null>(null);
  const [spoofWarning, setSpoofWarning] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [session, setSession] = useState<SavedSession | null>(() => loadSession());

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnectRetriesRef = useRef(0);
  const reconnectRetryTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);
  const autoReconnectPendingRef = useRef(false);
  const pendingMsgRef = useRef<ClientMessage | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const send = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }, []);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    setSocketStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      setSocketStatus('connected');
      setLastError(null);

      // Flush any queued room:create or room:join immediately
      if (pendingMsgRef.current) {
        const queued = pendingMsgRef.current;
        pendingMsgRef.current = null;
        try {
          ws.send(JSON.stringify(queued));
          return;
        } catch {
          // fall through
        }
      }

      if (optionsRef.current.skipAutoReconnect) {
        return;
      }

      const saved = loadSession();
      if (saved) {
        autoReconnectPendingRef.current = true;
        ws.send(
          JSON.stringify({
            type: 'room:reconnect',
            roomCode: saved.roomCode,
            sessionToken: saved.sessionToken,
          } satisfies ClientMessage)
        );
      }
    };

    ws.onmessage = (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'session:created':
        case 'session:joined': {
          const nextSession: SavedSession = {
            roomCode: msg.roomCode,
            playerId: msg.playerId,
            sessionToken: msg.sessionToken,
            playerName: msg.state.self.name,
          };
          saveSession(nextSession);
          setSession(nextSession);
          setRoomState(msg.state);
          setLastError(null);
          reconnectRetriesRef.current = 0;
          autoReconnectPendingRef.current = false;
          if (!msg.state.self.isOutOfBounds) setBoundaryWarning(null);
          if (msg.state.phase !== 'ACTIVE' || msg.state.self.role !== 'NORMAL') {
            setChatMessages([]);
          }
          break;
        }
        case 'state:sync':
          setRoomState(msg.state);
          if (!msg.state.self.isOutOfBounds) {
            setBoundaryWarning(null);
          }
          if (!msg.state.self.spoofFlagReason) {
            setSpoofWarning(null);
          }
          if (msg.state.phase !== 'ACTIVE' || msg.state.self.role !== 'NORMAL') {
            setChatMessages([]);
          }
          break;
        case 'team:locations':
          setRoomState((prev) => {
            if (
              !prev ||
              prev.phase !== 'ACTIVE' ||
              prev.self.role !== 'NORMAL' ||
              prev.self.status !== 'ACTIVE'
            ) {
              return prev;
            }
            return { ...prev, teamLocations: msg.markers };
          });
          break;
        case 'chat:history':
          if (Array.isArray(msg.messages)) {
            setChatMessages(msg.messages.slice(-100));
          }
          break;
        case 'chat:message':
          setChatMessages((prev) =>
            prev.some((m) => m.id === msg.message.id)
              ? prev
              : [...prev, msg.message].slice(-100)
          );
          break;
        case 'notification':
          optionsRef.current.onNotification?.(msg.notification);
          break;
        case 'boundary:warning':
          setBoundaryWarning({
            message: msg.message,
            distanceOutsideMeters: msg.distanceOutsideMeters,
            graceSeconds: msg.graceSeconds,
            outOfBoundsSince: msg.outOfBoundsSince,
          });
          break;
        case 'boundary:cleared':
          setBoundaryWarning(null);
          break;
        case 'spoof:warning':
          setSpoofWarning(msg.reason);
          break;
        case 'rejoin:denied':
          setLastError(msg.message);
          optionsRef.current.onRejoinDenied?.(msg.message);
          break;
        case 'error': {
          // During an automatic reconnect a room may temporarily appear missing
          // (e.g. the request landed on a freshly started server instance).
          // Retry the reconnect a few times before dropping the saved session.
          if (msg.code === 'ROOM_NOT_FOUND' && autoReconnectPendingRef.current) {
            if (reconnectRetriesRef.current < 4) {
              reconnectRetriesRef.current += 1;
              if (reconnectRetryTimerRef.current) {
                window.clearTimeout(reconnectRetryTimerRef.current);
              }
              reconnectRetryTimerRef.current = window.setTimeout(() => {
                reconnectRetryTimerRef.current = null;
                const saved = loadSession();
                const ws = wsRef.current;
                if (saved && ws && ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'room:reconnect',
                      roomCode: saved.roomCode,
                      sessionToken: saved.sessionToken,
                    } satisfies ClientMessage)
                  );
                }
              }, 1500);
              break;
            }
            autoReconnectPendingRef.current = false;
            reconnectRetriesRef.current = 0;
            saveSession(null);
            setSession(null);
            setLastError('Your room session could not be restored. Please rejoin the room.');
            break;
          }
          if (msg.code === 'SESSION_EXPIRED') {
            autoReconnectPendingRef.current = false;
            reconnectRetriesRef.current = 0;
            saveSession(null);
            setSession(null);
            break;
          }
          autoReconnectPendingRef.current = false;
          setLastError(msg.message);
          optionsRef.current.onError?.(msg.message);
          break;
        }
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (unmountedRef.current) return;
      setSocketStatus('reconnecting');
      const delay = Math.min(8000, 1000 * Math.pow(1.4, reconnectAttemptsRef.current));
      reconnectAttemptsRef.current += 1;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(connect, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    connect();

    // Heartbeat keepalive + immediate resync when returning to tab on Android
    const pingId = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage));
      }
    }, 20000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connect();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unmountedRef.current = true;
      window.clearInterval(pingId);
      document.removeEventListener('visibilitychange', onVisibility);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (reconnectRetryTimerRef.current) window.clearTimeout(reconnectRetryTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  const createRoom = useCallback(
    (playerName: string, boundary: GameBoundary, settings: Partial<GameSettings>) => {
      setLastError(null);
      const msg: ClientMessage = { type: 'room:create', playerName, boundary, settings };
      const sent = send(msg);
      if (!sent) {
        pendingMsgRef.current = msg;
        connect();
      }
      return sent;
    },
    [send, connect]
  );

  const joinRoom = useCallback(
    (roomCode: string, playerName: string) => {
      setLastError(null);
      const normalized = extractRoomCode(roomCode);
      if (normalized.length !== 6) {
        setLastError('Please enter a valid 6-character room code or invitation link.');
        return false;
      }
      const saved = loadSession();
      const msg: ClientMessage = {
        type: 'room:join',
        roomCode: normalized,
        playerName,
        sessionToken:
          saved && saved.roomCode === normalized ? saved.sessionToken : undefined,
      };
      const sent = send(msg);
      if (!sent) {
        pendingMsgRef.current = msg;
        setLastError('Connecting to server — joining room as soon as connected...');
        connect();
      }
      return sent;
    },
    [send, connect]
  );

  const requestRejoin = useCallback(() => {
    const saved = loadSession();
    if (!saved) return false;
    return send({
      type: 'room:rejoin_request',
      roomCode: saved.roomCode,
      sessionToken: saved.sessionToken,
    });
  }, [send]);

  const sendChatMessage = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      return send({ type: 'chat:send', text: trimmed });
    },
    [send]
  );

  const clearLocalRoom = useCallback(() => {
    pendingMsgRef.current = null;
    saveSession(null);
    setSession(null);
    setRoomState(null);
    setBoundaryWarning(null);
    setSpoofWarning(null);
    setLastError(null);
    setChatMessages([]);
  }, []);

  const leaveLobby = useCallback(() => {
    send({ type: 'room:leave_lobby' });
    clearLocalRoom();
  }, [send, clearLocalRoom]);

  return {
    socketStatus,
    roomState,
    session,
    boundaryWarning,
    spoofWarning,
    lastError,
    setLastError,
    chatMessages,
    sendChatMessage,
    send,
    createRoom,
    joinRoom,
    requestRejoin,
    leaveLobby,
    clearLocalRoom,
  };
}
