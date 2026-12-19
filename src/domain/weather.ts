// ============================================================
// A forecast for a route: the next three days at its start and at its
// highest point, from Open-Meteo, which corrects for height. This reads
// the answer and words it; src/online/weather.ts asks.
// ============================================================

import type { IconName } from '../lib/icons';

export interface DayForecast {
  /** "2026-12-19", the place's own date. */
  date: string;
  code: number;
  max: number;
  min: number;
  /** Chance of rain or snow, 0–100, or null where the model gives none. */
  rain: number | null;
  /** km/h */
  wind: number;
  gusts: number;
}

export interface PlaceForecast {
  /** Metres: the height Open-Meteo forecast for. */
  elevation: number;
  days: DayForecast[];
}

/** WMO weather codes, as Open-Meteo gives them, in words and an icon. */
export function weatherWords(code: number): { words: string; icon: IconName } {
  if (code === 0) return { words: 'Clear', icon: 'sun' };
  if (code <= 2) return { words: 'Partly cloudy', icon: 'cloudSun' };
  if (code === 3) return { words: 'Overcast', icon: 'cloud' };
  if (code === 45 || code === 48) return { words: 'Fog', icon: 'cloudFog' };
  if (code >= 51 && code <= 57) return { words: 'Drizzle', icon: 'cloudDrizzle' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { words: code >= 65 || code === 82 ? 'Heavy rain' : 'Rain', icon: 'cloudRain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { words: 'Snow', icon: 'snowflake' };
  if (code >= 95) return { words: 'Thunderstorms', icon: 'cloudLightning' };
  return { words: 'Cloudy', icon: 'cloud' };
}

interface OmDaily {
  time?: string[];
  weather_code?: number[];
  temperature_2m_max?: number[];
  temperature_2m_min?: number[];
  precipitation_probability_max?: (number | null)[];
  wind_speed_10m_max?: number[];
  wind_gusts_10m_max?: number[];
}

/** One place's answer, or each of several (Open-Meteo answers a list with a list). */
export function parseForecast(json: unknown): PlaceForecast[] {
  const list = Array.isArray(json) ? json : [json];
  return list.flatMap((p) => {
    const o = p as { elevation?: number; daily?: OmDaily; error?: boolean };
    const d = o?.daily;
    if (o?.error || !d?.time?.length) return [];
    const days = d.time.map((date, i) => ({
      date,
      code: d.weather_code?.[i] ?? 3,
      max: d.temperature_2m_max?.[i] ?? NaN,
      min: d.temperature_2m_min?.[i] ?? NaN,
      rain: d.precipitation_probability_max?.[i] ?? null,
      wind: d.wind_speed_10m_max?.[i] ?? 0,
      gusts: d.wind_gusts_10m_max?.[i] ?? 0,
    }));
    return [{ elevation: o.elevation ?? 0, days }];
  });
}

/** What's worth a warning on the hill: strong gusts, a freeze, storms. */
export function weatherWarning(day: DayForecast): string | null {
  if (day.code >= 95) return 'Thunderstorms forecast.';
  if (day.gusts >= 75) return 'Gale-force gusts: hard going on tops and ridges.';
  if (day.gusts >= 55) return 'Strong gusts on exposed ground.';
  if (day.max < 0) return 'Below freezing all day.';
  return null;
}

export const temperature = (c: number, imperial: boolean) => (Number.isFinite(c) ? `${Math.round(imperial ? (c * 9) / 5 + 32 : c)}°` : '–');
export const windSpeed = (kmh: number, imperial: boolean) => (imperial ? `${Math.round(kmh / 1.609344)} mph` : `${Math.round(kmh)} km/h`);
