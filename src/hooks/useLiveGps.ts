import { useCallback, useEffect, useRef, useState } from 'react';
import { reverseGeocodeRegion } from '../services/liveProviders.ts';
import type { OperationalRegion } from '../types/live.ts';

export interface LiveGpsFix {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  speedKmh?: number | null;
  headingDeg?: number | null;
  source: 'DEVICE_GPS' | 'MANUAL_PIN' | 'REGION_CENTER_FALLBACK';
  placeName: string;
  updatedAt: string;
}

export interface UseLiveGpsResult {
  fix: LiveGpsFix;
  locating: boolean;
  tracking: boolean;
  error: string | null;
  permissionState: 'prompt' | 'granted' | 'denied' | 'unsupported';
  acquireFix: (options?: { resolveRegion?: boolean }) => Promise<{
    fix: LiveGpsFix;
    region?: OperationalRegion;
  } | null>;
  startTracking: () => void;
  stopTracking: () => void;
  setManualPin: (lat: number, lng: number, label?: string) => void;
  clearError: () => void;
}

function describeGeolocationError(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Location permission denied. Allow location access in your browser or enter/tap coordinates manually.';
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return 'GPS signal unavailable on this device. Try again outdoors or pin your position manually.';
  }
  if (err.code === err.TIMEOUT) {
    return 'GPS fix timed out. Retrying with standard accuracy or pin your location manually.';
  }
  return err.message || 'Unable to acquire device GPS fix.';
}

function requestBrowserPosition(highAccuracy: boolean): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: highAccuracy,
      timeout: highAccuracy ? 8500 : 10000,
      maximumAge: highAccuracy ? 5000 : 45000,
    });
  });
}

export function useLiveGps(
  activeRegion: OperationalRegion,
  onFixStreamed?: (fix: LiveGpsFix) => void,
): UseLiveGpsResult {
  const [fix, setFix] = useState<LiveGpsFix>(() => ({
    latitude: activeRegion.latitude,
    longitude: activeRegion.longitude,
    source: 'REGION_CENTER_FALLBACK',
    placeName: activeRegion.displayName || activeRegion.name,
    updatedAt: new Date().toISOString(),
  }));
  const [locating, setLocating] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');

  const watchIdRef = useRef<number | null>(null);
  const onFixStreamedRef = useRef(onFixStreamed);
  const lastGeocodeKeyRef = useRef<string>('');

  useEffect(() => {
    onFixStreamedRef.current = onFixStreamed;
  }, [onFixStreamed]);

  // Keep fallback synced when switching regions unless user already holds a real GPS fix
  useEffect(() => {
    setFix((prev) => {
      if (prev.source === 'DEVICE_GPS') return prev;
      return {
        latitude: activeRegion.latitude,
        longitude: activeRegion.longitude,
        source: 'REGION_CENTER_FALLBACK',
        placeName: activeRegion.displayName || activeRegion.name,
        updatedAt: new Date().toISOString(),
      };
    });
  }, [activeRegion.id, activeRegion.latitude, activeRegion.longitude, activeRegion.name, activeRegion.displayName]);

  // Query browser permissions API if supported
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setPermissionState('unsupported');
      return;
    }
    if (!navigator.permissions?.query) return;
    let active = true;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (!active) return;
        setPermissionState(status.state as 'prompt' | 'granted' | 'denied');
        status.onchange = () => {
          if (active) setPermissionState(status.state as 'prompt' | 'granted' | 'denied');
        };
      })
      .catch(() => {
        // Permissions API may be restricted in sandboxed contexts
      });
    return () => {
      active = false;
    };
  }, []);

  const buildFixFromPosition = useCallback(
    async (
      pos: GeolocationPosition,
      resolveRegion: boolean,
    ): Promise<{ fix: LiveGpsFix; region?: OperationalRegion }> => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const accuracyMeters = Number.isFinite(pos.coords.accuracy)
        ? Math.round(pos.coords.accuracy)
        : undefined;
      const speedKmh =
        typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
          ? Math.round(pos.coords.speed * 3.6)
          : null;
      const headingDeg =
        typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
          ? Math.round(pos.coords.heading)
          : null;

      let placeName = `Live GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      let resolvedRegion: OperationalRegion | undefined;

      const geoKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (resolveRegion || lastGeocodeKeyRef.current !== geoKey) {
        lastGeocodeKeyRef.current = geoKey;
        try {
          const { region } = await reverseGeocodeRegion(lat, lng);
          resolvedRegion = region;
          placeName = region.displayName || region.name;
        } catch {
          // Keep raw coordinate label if reverse geocoder is throttled
        }
      }

      const nextFix: LiveGpsFix = {
        latitude: lat,
        longitude: lng,
        accuracyMeters,
        speedKmh,
        headingDeg,
        source: 'DEVICE_GPS',
        placeName,
        updatedAt: new Date(pos.timestamp || Date.now()).toISOString(),
      };
      return { fix: nextFix, region: resolvedRegion };
    },
    [],
  );

  const acquireFix = useCallback(
    async (options?: { resolveRegion?: boolean }) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setPermissionState('unsupported');
        setError('Geolocation is not supported in this browser. Enter coordinates manually.');
        return null;
      }

      setLocating(true);
      setError(null);

      try {
        let pos: GeolocationPosition;
        try {
          pos = await requestBrowserPosition(true);
        } catch (firstErr) {
          const geoErr = firstErr as GeolocationPositionError;
          if (geoErr?.code === geoErr?.PERMISSION_DENIED) {
            throw geoErr;
          }
          // Retry with standard network/Wi-Fi accuracy when high-accuracy GPS times out indoors
          pos = await requestBrowserPosition(false);
        }

        setPermissionState('granted');
        const result = await buildFixFromPosition(pos, Boolean(options?.resolveRegion));
        setFix(result.fix);
        onFixStreamedRef.current?.(result.fix);
        return result;
      } catch (err) {
        const geoErr = err as GeolocationPositionError;
        if (geoErr?.code === geoErr?.PERMISSION_DENIED) {
          setPermissionState('denied');
        }
        setError(describeGeolocationError(geoErr));
        return null;
      } finally {
        setLocating(false);
      }
    },
    [buildFixFromPosition],
  );

  const stopTracking = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setTracking(false);
  }, []);

  const startTracking = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setPermissionState('unsupported');
      setError('Live GPS tracking is not supported in this browser.');
      return;
    }
    if (watchIdRef.current !== null) return;

    setError(null);
    setTracking(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPermissionState('granted');
        void buildFixFromPosition(pos, false).then(({ fix: nextFix }) => {
          setFix((prev) => ({
            ...nextFix,
            placeName:
              nextFix.placeName.startsWith('Live GPS (') && !prev.placeName.startsWith('Live GPS (')
                ? prev.placeName
                : nextFix.placeName,
          }));
          onFixStreamedRef.current?.(nextFix);
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setPermissionState('denied');
          stopTracking();
        }
        setError(describeGeolocationError(err));
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 4000,
      },
    );
  }, [buildFixFromPosition, stopTracking]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const setManualPin = useCallback((lat: number, lng: number, label?: string) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setError(null);
    setFix({
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
      source: 'MANUAL_PIN',
      placeName: label || `Manual Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      updatedAt: new Date().toISOString(),
    });
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    fix,
    locating,
    tracking,
    error,
    permissionState,
    acquireFix,
    startTracking,
    stopTracking,
    setManualPin,
    clearError,
  };
}
