import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearHistoryAndStats,
  loadHistory,
  loadHostPresetSettings,
  loadSavedName,
  loadSession,
  loadSoundEnabled,
  loadStats,
  recordMatchResult,
  saveHostPresetSettings,
  saveName,
  saveSoundEnabled,
} from './lib/storage.ts';
import { playEventSound } from './lib/sound.ts';
import { useDeviceTelemetry } from './lib/useDeviceTelemetry.ts';
import { useGameSocket } from './lib/useGameSocket.ts';
import { SplashScreen, MainMenu } from './screens/SplashAndMenu.tsx';
import { CreateGameScreen, JoinGameScreen } from './screens/CreateAndJoin.tsx';
import { LobbyScreen, RoleRevealScreen } from './screens/LobbyAndReveal.tsx';
import { ActiveGameScreen } from './screens/ActiveGameScreen.tsx';
import { GameResultsScreen, SettingsScreen } from './screens/ResultsAndSettings.tsx';
import {
  extractRoomCode,
  type GameNotification,
  type GameSettings,
  type MatchHistoryRecord,
} from './shared/types.ts';

type Screen = 'splash' | 'menu' | 'create' | 'join' | 'settings';

function getInitialRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('room') || params.get('code') || params.get('roomCode') || '';
    if (fromQuery) {
      const code = extractRoomCode(fromQuery);
      if (code.length === 6) return code;
    }
    const hash = window.location.hash || '';
    if (/[#&?](?:room|code|roomCode)=/i.test(hash) || /^#[A-Z0-9]{6}$/i.test(hash)) {
      const fromHash = extractRoomCode(hash);
      if (fromHash.length === 6) return fromHash;
    }
    const pathMatch = window.location.pathname.match(/\/join\/([A-Za-z0-9\-_]{4,12})/i);
    if (pathMatch && pathMatch[1]) {
      const code = extractRoomCode(pathMatch[1]);
      if (code.length === 6) return code;
    }
    return '';
  } catch {
    return '';
  }
}

export default function App() {
  const [initialJoinCode, setInitialJoinCode] = useState<string>(() => getInitialRoomCodeFromUrl());
  const [screen, setScreen] = useState<Screen>(() => (getInitialRoomCodeFromUrl() ? 'join' : 'splash'));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundEnabled());
  const [hostDefaults, setHostDefaults] = useState<GameSettings>(() => loadHostPresetSettings());
  const [history, setHistory] = useState<MatchHistoryRecord[]>(() => loadHistory());
  const [stats, setStats] = useState(() => loadStats());
  const [savedName, setSavedName] = useState<string>(() => loadSavedName());
  const [toast, setToast] = useState<GameNotification | null>(null);
  const [roleAckedForRoom, setRoleAckedForRoom] = useState<string | null>(null);
  const [lastLocationSentAt, setLastLocationSentAt] = useState<number | null>(null);

  const recordedRoomsRef = useRef<Set<string>>(new Set());
  const lastLocationSentRef = useRef<number>(0);

  const handleNotification = useCallback(
    (note: GameNotification) => {
      if (note.type === 'CAPTURE' || note.type === 'LEAVE' || note.type === 'BOUNDARY_OUT' || note.type === 'GAME_END') {
        setToast(note);
        playEventSound(note.type, soundEnabled);
      }
    },
    [soundEnabled]
  );

  const skipAutoReconnectForInvite = Boolean(
    initialJoinCode && loadSession()?.roomCode !== initialJoinCode
  );

  const {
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
  } = useGameSocket({
    skipAutoReconnect: skipAutoReconnectForInvite,
    onNotification: handleNotification,
  });

  // React to invite link changes via popstate/hashchange
  useEffect(() => {
    const syncFromUrl = () => {
      const code = getInitialRoomCodeFromUrl();
      if (code) {
        setInitialJoinCode(code);
        setScreen('join');
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  // Remove ?room= param once successfully inside a room so later refreshes reconnect cleanly
  useEffect(() => {
    if (!roomState) return;
    if (window.location.search.includes('room=') || window.location.search.includes('code=') || window.location.pathname.startsWith('/join/')) {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore
      }
    }
  }, [roomState]);

  // Collect real GPS continuously strictly during ACTIVE gameplay while player is ACTIVE
  const isActivelyPlaying =
    roomState?.phase === 'ACTIVE' && roomState.self.status === 'ACTIVE';

  const {
    gpsStatus,
    gpsError,
    lastReading,
    isLocating,
    livePreview,
    setLivePreview,
    batteryLevel,
    lowBattery,
    wakeLockActive: _wakeLockActive,
    requestGpsFix,
    setManualLocation,
    clearLocationCache,
  } = useDeviceTelemetry(isActivelyPlaying);

  // Auto-dismiss transient notification toast
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Share GPS readiness while in lobby
  useEffect(() => {
    if (roomState?.phase === 'LOBBY') {
      send({
        type: 'player:gps_ready',
        ready: gpsStatus === 'granted' && lastReading !== null,
        accuracy: lastReading ? lastReading.accuracy : null,
      });
    }
  }, [roomState?.phase, gpsStatus, lastReading, send]);

  const lastReadingRef = useRef(lastReading);
  lastReadingRef.current = lastReading;
  const activeStartedAtRef = useRef<number | null>(null);

  // Stream real device GPS coordinates to authoritative server during ACTIVE play only
  useEffect(() => {
    if (!isActivelyPlaying) {
      activeStartedAtRef.current = null;
      return;
    }
    const startedAt = activeStartedAtRef.current ?? Date.now();
    activeStartedAtRef.current = startedAt;

    const sendLatest = () => {
      const reading = lastReadingRef.current;
      if (!reading || reading.source === 'manual') return;
      const now = Date.now();
      // Ignore leftover fixes captured long before the round started, but keep
      // resending the latest live fix every tick even if the OS stops emitting
      // new callbacks while stationary.
      const eligible =
        reading.timestamp >= startedAt - 1500 || now - reading.timestamp < 15000;
      if (!eligible) return;
      // Throttle outbound updates to max once per 2s to preserve battery on Wi-Fi
      if (now - lastLocationSentRef.current < 1900) return;
      lastLocationSentRef.current = now;
      setLastLocationSentAt(now);
      send({
        type: 'player:location',
        lat: reading.lat,
        lng: reading.lng,
        accuracy: reading.accuracy,
        speed: reading.speed,
        // Send-time timestamp: the server measures speed against the previous
        // report, and this keeps stationary cached fixes from looking stale.
        timestamp: now,
      });
    };

    sendLatest();
    const id = window.setInterval(sendLatest, 2000);
    return () => window.clearInterval(id);
  }, [isActivelyPlaying, requestGpsFix, send]);

  // After any reconnect (e.g. Vercel's 300s WebSocket limit) grab a fresh fix
  // so the server instance can immediately place this player on the map.
  useEffect(() => {
    if (!isActivelyPlaying || socketStatus !== 'connected') return;
    void requestGpsFix();
  }, [isActivelyPlaying, socketStatus, requestGpsFix]);

  const handleSendLiveLocation = useCallback(async () => {
    const fix = await requestGpsFix();
    if (fix && isActivelyPlaying) {
      const now = Date.now();
      lastLocationSentRef.current = now;
      setLastLocationSentAt(now);
      send({
        type: 'player:location',
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        speed: fix.speed,
        timestamp: fix.timestamp,
      });
    }
    return fix;
  }, [requestGpsFix, isActivelyPlaying, send]);

  // Share device battery status with room for low-battery warning visibility
  useEffect(() => {
    if (!roomState || batteryLevel === null) return;
    send({
      type: 'player:battery',
      level: batteryLevel,
      low: lowBattery,
    });
  }, [roomState?.roomCode, batteryLevel, lowBattery, send]);

  // Trigger role reveal chime once when transitioning into ACTIVE
  useEffect(() => {
    if (
      roomState?.phase === 'ACTIVE' &&
      roomState.self.role &&
      roleAckedForRoom !== roomState.roomCode
    ) {
      playEventSound('ROLE_REVEAL', soundEnabled);
    }
  }, [roomState?.phase, roomState?.self.role, roomState?.roomCode, roleAckedForRoom, soundEnabled]);

  // Delete client-side location cache & save match summary when session ends
  useEffect(() => {
    if (roomState?.phase !== 'ENDED' || !roomState.results) return;
    clearLocationCache();
    setLastLocationSentAt(null);
    const recordId = `${roomState.roomCode}_${roomState.results.endedAt}`;
    if (recordedRoomsRef.current.has(recordId)) return;
    recordedRoomsRef.current.add(recordId);

    const updated = recordMatchResult({
      id: recordId,
      roomCode: roomState.roomCode,
      date: roomState.results.endedAt,
      winner: roomState.results.winner,
      reason: roomState.results.reason,
      impostorName: roomState.results.impostorName,
      myName: roomState.self.name,
      myRole: roomState.self.role ?? 'NORMAL',
      myFinalStatus: roomState.self.status,
      totalPlayers: roomState.results.players.length,
      capturedCount: roomState.results.capturedCount,
      leftCount: roomState.results.leftCount,
      outCount: roomState.results.outCount,
    });
    setHistory(updated.history);
    setStats(updated.stats);
  }, [roomState, clearLocationCache]);

  const handleCreate = (
    name: string,
    boundary: Parameters<typeof createRoom>[1],
    settings: GameSettings
  ) => {
    saveName(name);
    setSavedName(name);
    createRoom(name, boundary, settings);
  };

  const handleJoin = (code: string, name: string) => {
    saveName(name);
    setSavedName(name);
    joinRoom(code, name);
  };

  const handleSaveDefaults = (next: GameSettings) => {
    setHostDefaults(next);
    saveHostPresetSettings(next);
  };

  const handleToggleSound = (enabled: boolean) => {
    setSoundEnabled(enabled);
    saveSoundEnabled(enabled);
  };

  const handleResetStats = () => {
    clearHistoryAndStats();
    setHistory([]);
    setStats(loadStats());
  };

  const renderScreen = () => {
    // Active Room Phases take precedence over menu/create/join views
    if (roomState) {
      if (roomState.phase === 'LOBBY') {
        return (
          <LobbyScreen
            state={roomState}
            ownLocation={lastReading}
            lastError={lastError}
            onStartGame={() => send({ type: 'host:start_game' })}
            onEndLobby={() => send({ type: 'host:end_game' })}
            onUpdateBoundary={(boundary) =>
              send({ type: 'host:update_boundary', boundary })
            }
            onUpdateSettings={(settings) =>
              send({ type: 'host:update_settings', settings })
            }
            onRequestGps={requestGpsFix}
            isLocating={isLocating}
            onLeaveLobbyLocal={() => {
              leaveLobby();
              setInitialJoinCode('');
              setScreen('menu');
            }}
          />
        );
      }

      if (roomState.phase === 'ACTIVE') {
        if (roomState.self.role && roleAckedForRoom !== roomState.roomCode) {
          return (
            <RoleRevealScreen
              role={roomState.self.role}
              impostorPingSeconds={roomState.settings.impostorPingIntervalSeconds}
              normalPingSeconds={roomState.settings.normalPingIntervalSeconds}
              timeLimitSeconds={roomState.settings.timeLimitSeconds}
              captureRadiusMeters={roomState.settings.captureRadiusMeters}
              onContinue={() => {
                setRoleAckedForRoom(roomState.roomCode);
                void handleSendLiveLocation();
              }}
            />
          );
        }

        return (
          <ActiveGameScreen
            state={roomState}
            socketStatus={socketStatus}
            gpsStatus={gpsStatus}
            gpsError={gpsError}
            ownLocation={lastReading}
            batteryLevel={batteryLevel}
            lowBattery={lowBattery}
            boundaryWarning={boundaryWarning}
            spoofWarning={spoofWarning}
            isLocating={isLocating}
            lastLocationSentAt={lastLocationSentAt}
            chatMessages={chatMessages}
            onSendChatMessage={sendChatMessage}
            onRequestGps={requestGpsFix}
            onSendLiveLocation={handleSendLiveLocation}
            onLeaveGame={() => send({ type: 'player:leave_game' })}
            onRequestRejoin={() => requestRejoin()}
            onAuthorizeRejoin={(targetPlayerId, approve) =>
              send({ type: 'host:authorize_rejoin', targetPlayerId, approve })
            }
            onEndGame={() => send({ type: 'host:end_game' })}
          />
        );
      }

      if (roomState.phase === 'ENDED' && roomState.results) {
        return (
          <GameResultsScreen
            results={roomState.results}
            locationDataPurged={roomState.locationDataPurged}
            onPlayAgain={() => {
              clearLocalRoom();
              setRoleAckedForRoom(null);
              setScreen('create');
            }}
            onBackToMenu={() => {
              clearLocalRoom();
              setRoleAckedForRoom(null);
              setScreen('menu');
            }}
          />
        );
      }
    }

    switch (screen) {
      case 'splash':
        return <SplashScreen onEnter={() => setScreen('menu')} />;
      case 'create':
        return (
          <CreateGameScreen
            defaultName={savedName}
            defaultSettings={hostDefaults}
            gpsReading={lastReading}
            gpsStatus={gpsStatus}
            gpsError={gpsError}
            isLocating={isLocating}
            livePreview={livePreview}
            onToggleLivePreview={setLivePreview}
            onSetManualLocation={setManualLocation}
            lastError={lastError}
            onRequestGps={requestGpsFix}
            onCreate={handleCreate}
            onBack={() => {
              setLastError(null);
              setScreen('menu');
            }}
          />
        );
      case 'join':
        return (
          <JoinGameScreen
            defaultName={savedName}
            initialRoomCode={initialJoinCode}
            gpsStatus={gpsStatus}
            gpsReading={lastReading}
            gpsError={gpsError}
            isLocating={isLocating}
            lastError={lastError}
            socketStatus={socketStatus}
            onRequestGps={requestGpsFix}
            onJoin={handleJoin}
            onBack={() => {
              setLastError(null);
              setScreen('menu');
            }}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            settings={hostDefaults}
            soundEnabled={soundEnabled}
            stats={stats}
            history={history}
            onSaveSettings={handleSaveDefaults}
            onToggleSound={handleToggleSound}
            onResetStats={handleResetStats}
            onBack={() => setScreen('menu')}
          />
        );
      case 'menu':
      default:
        return (
          <MainMenu
            stats={stats}
            history={history}
            savedSession={session}
            socketStatus={socketStatus}
            onCreateGame={() => {
              setLastError(null);
              setScreen('create');
            }}
            onJoinGame={() => {
              setLastError(null);
              setScreen('join');
            }}
            onOpenSettings={() => setScreen('settings')}
            onResumeSession={() => {
              if (!session) return;
              send({
                type: 'room:reconnect',
                roomCode: session.roomCode,
                sessionToken: session.sessionToken,
              });
            }}
            onDiscardSession={() => clearLocalRoom()}
          />
        );
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#0B0E11] text-[#E6EDF3]">
      {renderScreen()}

      {/* Event-only floating toast notification (Capture / Leave / Boundary Out / Game End) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[calc(1rem+env(safe-area-inset-top))] right-3 left-3 z-[950] mx-auto max-w-md rounded-xl border border-white/15 bg-[#141920]/95 px-4 py-3 text-sm text-white shadow-2xl backdrop-blur-md sm:right-4 sm:left-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div
                className={`text-xs font-semibold ${
                  toast.type === 'CAPTURE'
                    ? 'text-[#EF4444]'
                    : toast.type === 'LEAVE'
                    ? 'text-[#F59E0B]'
                    : toast.type === 'BOUNDARY_OUT'
                    ? 'text-[#F59E0B]'
                    : 'text-[#10B981]'
                }`}
              >
                {toast.type === 'CAPTURE'
                  ? 'Capture confirmed'
                  : toast.type === 'LEAVE'
                  ? 'Player left'
                  : toast.type === 'BOUNDARY_OUT'
                  ? 'Boundary elimination'
                  : 'Game finished'}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-[#E6EDF3]">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs text-[#9BA7B4] hover:text-white"
              aria-label="Dismiss notification"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
