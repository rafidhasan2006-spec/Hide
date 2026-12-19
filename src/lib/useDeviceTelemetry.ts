import { useCallback, useEffect, useRef, useState } from 'react';

export interface GpsReading {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  timestamp: number;
  source?: 'gps' | 'manual';
}

export type GpsPermissionState = 'prompt' | 'granted' | 'denied' | 'unavailable';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

export function useDeviceTelemetry(activeTracking: boolean) {
  const [gpsStatus, setGpsStatus] = useState<GpsPermissionState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unavailable'
  );
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lastReading, setLastReading] = useState<GpsReading | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [livePreview, setLivePreview] = useState<boolean>(false);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [batteryCharging, setBatteryCharging] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const shouldWatch = activeTracking || livePreview;

  const formatGpsError = useCallback((err: GeolocationPositionError): string => {
    if (err.code === err.PERMISSION_DENIED) {
      return 'Location permission denied. Allow GPS access in your browser settings.';
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return 'GPS position unavailable. Move outdoors or enter coordinates manually.';
    }
    return 'GPS request timed out. Try again or add coordinates manually.';
  }, []);

  const requestGpsFix = useCallback((): Promise<GpsReading | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setGpsStatus('unavailable');
        setGpsError('Geolocation is not supported on this device or browser.');
        resolve(null);
        return;
      }

      setIsLocating(true);
      setGpsError(null);

      const handleSuccess = (pos: GeolocationPosition) => {
        const reading: GpsReading = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 20,
          speed: pos.coords.speed,
          // Use receipt time so stationary/desktop devices with cached browser fixes
          // are not treated as stale by the server's timestamp checks.
          timestamp: Date.now(),
          source: 'gps',
        };
        setGpsStatus('granted');
        setGpsError(null);
        setLastReading(reading);
        setIsLocating(false);
        resolve(reading);
      };

      // Try high accuracy first; fall back cleanly to standard accuracy on timeout
      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setGpsStatus('denied');
            setGpsError(formatGpsError(err));
            setIsLocating(false);
            resolve(null);
            return;
          }
          navigator.geolocation.getCurrentPosition(
            handleSuccess,
            (fallbackErr) => {
              if (fallbackErr.code === fallbackErr.PERMISSION_DENIED) {
                setGpsStatus('denied');
              }
              setGpsError(formatGpsError(fallbackErr));
              setIsLocating(false);
              resolve(null);
            },
            {
              enableHighAccuracy: false,
              timeout: 10000,
              maximumAge: 15000,
            }
          );
        },
        {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 5000,
        }
      );
    });
  }, [formatGpsError]);

  const setManualLocation = useCallback((lat: number, lng: number, accuracy = 10): GpsReading => {
    const reading: GpsReading = {
      lat,
      lng,
      accuracy,
      speed: null,
      timestamp: Date.now(),
      source: 'manual',
    };
    setGpsError(null);
    setLastReading(reading);
    return reading;
  }, []);

  // Watch GPS when in active gameplay OR when user toggles Live Location preview during setup
  useEffect(() => {
    if (!shouldWatch) {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      return;
    }

    let disposed = false;
    let gotFix = false;

    const applyFix = (pos: GeolocationPosition, fallbackAccuracy: number) => {
      if (disposed) return;
      gotFix = true;
      setGpsStatus('granted');
      setGpsError(null);
      setLastReading({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : fallbackAccuracy,
        speed: pos.coords.speed,
        // Receipt time keeps live updates flowing even when the OS reuses an
        // unchanged cached fix (common on laptops / stationary phones).
        timestamp: Date.now(),
        source: 'gps',
      });
    };

    const startWatch = () => {
      if (disposed) return;
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => applyFix(pos, 20),
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setGpsStatus('denied');
            setGpsError('Location access denied. Enable GPS permission to use live location.');
            setLivePreview(false);
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setGpsError('Searching for GPS signal...');
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 3000,
          timeout: 15000,
        }
      );
    };

    startWatch();

    // If high-accuracy GPS is slow to lock (indoors / laptops), grab a quick
    // network-based fix so the live location appears on the map right away.
    const fallbackTimer = window.setTimeout(() => {
      if (disposed || gotFix) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => applyFix(pos, 50),
        () => {},
        {
          enableHighAccuracy: false,
          maximumAge: 60000,
          timeout: 10000,
        }
      );
    }, 6000);

    // Some mobile browsers suspend geolocation watchers while backgrounded.
    // Re-arm the watcher whenever the app returns to the foreground.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        startWatch();
        if (!gotFix) {
          navigator.geolocation.getCurrentPosition(
            (pos) => applyFix(pos, 50),
            () => {},
            { enableHighAccuracy: false, maximumAge: 30000, timeout: 10000 }
          );
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearTimeout(fallbackTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [shouldWatch]);

  const clearLocationCache = useCallback(() => {
    setLastReading(null);
    setLivePreview(false);
  }, []);

  // Battery Status API monitoring
  useEffect(() => {
    let battery: BatteryManagerLike | null = null;
    const navWithBattery = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    if (!navWithBattery.getBattery) return;

    const update = () => {
      if (!battery) return;
      setBatteryLevel(Math.round(battery.level * 100));
      setBatteryCharging(Boolean(battery.charging));
    };

    navWithBattery
      .getBattery()
      .then((b) => {
        battery = b;
        update();
        battery.addEventListener('levelchange', update);
        battery.addEventListener('chargingchange', update);
      })
      .catch(() => {});

    return () => {
      if (battery) {
        battery.removeEventListener('levelchange', update);
        battery.removeEventListener('chargingchange', update);
      }
    };
  }, []);

  // Online / Offline connectivity
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Screen Wake Lock during active game
  useEffect(() => {
    if (!activeTracking) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
        setWakeLockActive(false);
      }
      return;
    }

    const requestLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
          setWakeLockActive(true);
          wakeLockRef.current.addEventListener('release', () => {
            setWakeLockActive(false);
          });
        }
      } catch {
        setWakeLockActive(false);
      }
    };

    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && activeTracking) {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
        setWakeLockActive(false);
      }
    };
  }, [activeTracking]);

  return {
    gpsStatus,
    gpsError,
    lastReading,
    isLocating,
    livePreview,
    setLivePreview,
    batteryLevel,
    batteryCharging,
    lowBattery: batteryLevel !== null && batteryLevel <= 20 && !batteryCharging,
    isOnline,
    wakeLockActive,
    requestGpsFix,
    setManualLocation,
    clearLocationCache,
  };
}
