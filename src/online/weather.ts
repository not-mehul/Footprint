// The forecast from Open-Meteo (open-meteo.com). Sent: the route's start
// and highest point, rounded to two places (about a kilometre), with
// their heights so the forecast is for the hill, not the valley. The last
// answer for each place is kept on the phone for a day, to show with its
// age when there's no signal.

import { parseForecast, type PlaceForecast } from '../domain/weather';
import { getJson } from './net';

const API = 'https://api.open-meteo.com/v1/forecast';
const KEEP_MS = 24 * 3_600_000;

export interface Forecast {
  places: PlaceForecast[];
  /** When it was fetched. */
  at: number;
}

export async function forecast(places: readonly { lat: number; lon: number; elevation: number | null }[], signal?: AbortSignal): Promise<Forecast> {
  const r = (v: number) => v.toFixed(2);
  const q = [
    `latitude=${places.map((p) => r(p.lat)).join(',')}`,
    `longitude=${places.map((p) => r(p.lon)).join(',')}`,
    ...(places.every((p) => p.elevation !== null) ? [`elevation=${places.map((p) => Math.round(p.elevation!)).join(',')}`] : []),
    'daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
    'timezone=auto',
    'forecast_days=3',
  ].join('&');
  const key = `fp-weather:${q.split('&daily')[0]}`;
  try {
    const parsed = parseForecast(await getJson(`${API}?${q}`, { signal, keepMs: 3_600_000 }));
    if (!parsed.length) throw new Error('No forecast');
    const fresh = { places: parsed, at: Date.now() };
    try {
      localStorage.setItem(key, JSON.stringify(fresh));
    } catch {
      // Storage full or off: the forecast still shows, it just isn't kept.
    }
    return fresh;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    const kept = readKept(key);
    if (kept) return kept;
    throw err;
  }
}

function readKept(key: string): Forecast | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Forecast | null;
    return v && Date.now() - v.at < KEEP_MS ? v : null;
  } catch {
    return null;
  }
}
