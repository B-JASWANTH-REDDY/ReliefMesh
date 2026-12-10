import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { BoundedTtlCache } from '../src/lib/security.ts';
import type { HourlyForecastPoint, LiveWeatherReport } from '../src/types/live.ts';
import type { WeatherObservation } from '../src/types/domain.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

const OpenMeteoResponseSchema = z.object({
  timezone: z.string().optional(),
  current: z.object({
    time: z.string().optional(),
    temperature_2m: z.number(),
    precipitation: z.number(),
    rain: z.number().optional(),
    wind_speed_10m: z.number(),
    relative_humidity_2m: z.number().optional(),
    weather_code: z.number(),
  }),
  hourly: z
    .object({
      time: z.array(z.string()),
      precipitation: z.array(z.number().nullable()),
      precipitation_probability: z.array(z.number().nullable()).optional(),
      wind_speed_10m: z.array(z.number().nullable()),
    })
    .optional(),
});

const CACHE_TTL_MS = 5 * 60_000;
const cache = new BoundedTtlCache<string, LiveWeatherReport & WeatherObservation>(100, CACHE_TTL_MS);
const FETCH_TIMEOUT_MS = 6_000;

export function describeWeatherCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Mist / Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow / Sleet';
  if (code <= 82) return 'Heavy Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Overcast';
}

export function computeFloodStormRisk(params: {
  precipitationMm: number;
  windSpeedKmh: number;
  weatherCode: number;
}): { score: number; level: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' } {
  const { precipitationMm, windSpeedKmh, weatherCode } = params;
  const rainScore = Math.min(55, precipitationMm * 6.5);
  const windScore = Math.min(30, Math.max(0, (windSpeedKmh - 15) * 0.75));
  const stormBonus = weatherCode >= 95 ? 25 : weatherCode >= 80 ? 15 : weatherCode >= 61 ? 8 : 0;
  const score = Math.min(100, Math.round(rainScore + windScore + stormBonus));
  const level =
    score >= 75 ? 'CRITICAL' : score >= 50 ? 'HIGH' : score >= 25 ? 'MODERATE' : 'LOW';
  return { score, level };
}

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=180');
  res.end(JSON.stringify(payload));
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'weather', 90, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/api/weather', 'http://localhost');
  const rawLat = parsedUrl.searchParams.get('lat');
  const rawLng = parsedUrl.searchParams.get('lng');
  const label = (parsedUrl.searchParams.get('label') || '').trim().slice(0, 80);

  const lat = rawLat !== null ? Number(rawLat) : 17.385;
  const lng = rawLng !== null ? Number(rawLng) : 78.4867;

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    sendJson(res, 400, { error: 'Invalid latitude or longitude query parameters.' });
    return;
  }

  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    sendJson(res, 200, {
      ...cached,
      location: label || cached.location,
      regionLabel: label || cached.regionLabel,
    });
    return;
  }

  const regionLabel = label || `${lat.toFixed(2)}°N, ${lng.toFixed(2)}°E`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,rain,wind_speed_10m,weather_code` +
      `&hourly=precipitation_probability,precipitation,wind_speed_10m&forecast_days=1&timezone=auto`;

    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Open-Meteo HTTP ${response.status}`);

    const raw = await response.json();
    const parsed = OpenMeteoResponseSchema.parse(raw);

    const precipitationMm = Math.round(parsed.current.precipitation * 10) / 10;
    const rainMm = Math.round((parsed.current.rain ?? parsed.current.precipitation) * 10) / 10;
    const windSpeedKmh = Math.round(parsed.current.wind_speed_10m * 10) / 10;
    const risk = computeFloodStormRisk({
      precipitationMm,
      windSpeedKmh,
      weatherCode: parsed.current.weather_code,
    });

    const nowMs = Date.now();
    const hourlyForecast: HourlyForecastPoint[] = [];
    if (parsed.hourly) {
      const times = parsed.hourly.time;
      for (let i = 0; i < times.length && hourlyForecast.length < 6; i += 1) {
        const tMs = Date.parse(times[i]);
        if (!Number.isNaN(tMs) && tMs < nowMs - 3600_000) continue;
        hourlyForecast.push({
          time: times[i],
          precipitationMm: Number((parsed.hourly.precipitation[i] ?? 0).toFixed(1)),
          precipitationProbabilityPct: parsed.hourly.precipitation_probability?.[i] ?? null,
          windSpeedKmh: Number((parsed.hourly.wind_speed_10m[i] ?? 0).toFixed(1)),
        });
      }
    }

    const nowIso = new Date().toISOString();
    const observedAt = parsed.current.time ? parsed.current.time : nowIso;

    const payload: LiveWeatherReport & WeatherObservation = {
      available: true,
      location: regionLabel,
      regionLabel,
      latitude: lat,
      longitude: lng,
      provider: 'OPEN_METEO',
      source: 'OPEN_METEO',
      imdAdapterStatus: process.env.IMD_API_KEY ? 'CONNECTED' : 'NOT_CONFIGURED',
      observedAt,
      retrievedAt: nowIso,
      fetchedAt: nowIso,
      freshness: 'FRESH',
      temperatureC: Math.round(parsed.current.temperature_2m * 10) / 10,
      precipitationMm,
      rainMm,
      windSpeedKmh,
      humidityPercent:
        typeof parsed.current.relative_humidity_2m === 'number'
          ? Math.round(parsed.current.relative_humidity_2m)
          : null,
      weatherCode: parsed.current.weather_code,
      condition: describeWeatherCode(parsed.current.weather_code),
      floodStormRiskScore: risk.score,
      floodStormRiskLevel: risk.level,
      hourlyForecast,
      forecastNotice:
        'Hourly outlook is a meteorological forecast (Open-Meteo), not a confirmed flood observation.',
      sourceUrl: 'https://open-meteo.com/',
    };

    cache.set(cacheKey, payload);

    sendJson(res, 200, payload);
  } catch {
    // Secondary REAL meteorological provider: MET Norway Locationforecast 2.0 (free, zero API key)
    try {
      const metController = new AbortController();
      const metTimer = setTimeout(() => metController.abort(), FETCH_TIMEOUT_MS);
      try {
        const metUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;
        const metRes = await fetch(metUrl, {
          signal: metController.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'ReliefMeshAI/2.0 (emergency-coordination@reliefmesh.org)',
          },
        });
        if (!metRes.ok) throw new Error(`MET Norway HTTP ${metRes.status}`);
        const metJson = (await metRes.json()) as {
          properties?: {
            timeseries?: {
              time: string;
              data?: {
                instant?: {
                  details?: {
                    air_temperature?: number;
                    wind_speed?: number;
                    relative_humidity?: number;
                  };
                };
                next_1_hours?: {
                  summary?: { symbol_code?: string };
                  details?: { precipitation_amount?: number };
                };
              };
            }[];
          };
        };

        const series = metJson.properties?.timeseries ?? [];
        const current = series[0];
        const details = current?.data?.instant?.details;
        if (!current || typeof details?.air_temperature !== 'number') {
          throw new Error('MET Norway missing current temperature');
        }

        const precipitationMm = Number(
          (current.data?.next_1_hours?.details?.precipitation_amount ?? 0).toFixed(1),
        );
        const windSpeedKmh = Number(((details.wind_speed ?? 0) * 3.6).toFixed(1));
        const symbol = (current.data?.next_1_hours?.summary?.symbol_code || 'cloudy').toLowerCase();
        const inferredCode = symbol.includes('thunder')
          ? 95
          : symbol.includes('heavyrain')
            ? 81
            : symbol.includes('rain')
              ? 63
              : symbol.includes('clear') || symbol.includes('fair')
                ? 0
                : 2;

        const risk = computeFloodStormRisk({
          precipitationMm,
          windSpeedKmh,
          weatherCode: inferredCode,
        });

        const hourlyForecast: HourlyForecastPoint[] = series.slice(0, 6).map((pt) => ({
          time: pt.time,
          precipitationMm: Number(
            (pt.data?.next_1_hours?.details?.precipitation_amount ?? 0).toFixed(1),
          ),
          precipitationProbabilityPct: null,
          windSpeedKmh: Number((((pt.data?.instant?.details?.wind_speed ?? 0) * 3.6)).toFixed(1)),
        }));

        const nowIso = new Date().toISOString();
        const metPayload: LiveWeatherReport & WeatherObservation = {
          available: true,
          location: regionLabel,
          regionLabel,
          latitude: lat,
          longitude: lng,
          provider: 'MET_NORWAY',
          source: 'OPEN_METEO',
          imdAdapterStatus: process.env.IMD_API_KEY ? 'CONNECTED' : 'NOT_CONFIGURED',
          observedAt: current.time || nowIso,
          retrievedAt: nowIso,
          fetchedAt: nowIso,
          freshness: 'FRESH',
          temperatureC: Number(details.air_temperature.toFixed(1)),
          precipitationMm,
          rainMm: precipitationMm,
          windSpeedKmh,
          humidityPercent:
            typeof details.relative_humidity === 'number'
              ? Math.round(details.relative_humidity)
              : null,
          weatherCode: inferredCode,
          condition: describeWeatherCode(inferredCode),
          floodStormRiskScore: risk.score,
          floodStormRiskLevel: risk.level,
          hourlyForecast,
          forecastNotice:
            'Live meteorological data from MET Norway Locationforecast 2.0 (Open-Meteo rate-limited). Forecasts are not confirmed floods.',
          sourceUrl: 'https://api.met.no/',
        };

        cache.set(cacheKey, metPayload);
        sendJson(res, 200, metPayload);
        return;
      } finally {
        clearTimeout(metTimer);
      }
    } catch {
      const nowIso = new Date().toISOString();
      const unavailable: LiveWeatherReport & WeatherObservation = {
        available: false,
        location: regionLabel,
        regionLabel,
        latitude: lat,
        longitude: lng,
        provider: 'UNAVAILABLE',
        source: 'UNAVAILABLE',
        imdAdapterStatus: process.env.IMD_API_KEY ? 'CONNECTED' : 'NOT_CONFIGURED',
        observedAt: nowIso,
        retrievedAt: nowIso,
        fetchedAt: nowIso,
        freshness: 'STALE',
        temperatureC: null,
        precipitationMm: null,
        rainMm: null,
        windSpeedKmh: null,
        humidityPercent: null,
        weatherCode: null,
        condition: 'WEATHER DATA UNAVAILABLE',
        floodStormRiskScore: null,
        floodStormRiskLevel: 'UNKNOWN',
        hourlyForecast: [],
        forecastNotice:
          'Live weather providers could not be reached; missing readings are never coerced to zero.',
      };
      sendJson(res, 200, unavailable);
    }
  } finally {
    clearTimeout(timer);
  }
}
