// ============================================================
// Sunrise and sunset, worked out on the phone (no network): the
// astronomical formulae as published by NOAA, in the compact form used
// by the suncalc library. Good to a minute or so, which is all a walker
// planning around daylight needs.
// ============================================================

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;
const J0 = 0.0009;
/** The sun's centre this far below the horizon is sunrise or sunset (refraction and its radius). */
const HORIZON = -0.833 * RAD;

const toDays = (date: number) => date / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (j: number) => (j + 0.5 - J1970) * DAY_MS;
const meanAnomaly = (d: number) => RAD * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (m: number) => m + RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) + RAD * 102.9372 + Math.PI;
const declination = (l: number) => Math.asin(Math.sin(OBLIQUITY) * Math.sin(l));
const transit = (ds: number, m: number, l: number) => J2000 + ds + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * l);

export interface SunTimes {
  /** Epoch ms, or null where the sun doesn't rise or set that day (polar day or night). */
  sunrise: number | null;
  sunset: number | null;
  noon: number;
}

/** Sunrise, noon and sunset for the day around `date` at a place. */
export function sunTimes(date: number, lat: number, lon: number): SunTimes {
  const lw = RAD * -lon;
  const phi = RAD * lat;
  const d = toDays(date);
  const n = Math.round(d - J0 - lw / (2 * Math.PI));
  const ds = J0 + lw / (2 * Math.PI) + n;
  const m = meanAnomaly(ds);
  const l = eclipticLongitude(m);
  const dec = declination(l);
  const noon = transit(ds, m, l);
  const cosW = (Math.sin(HORIZON) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (cosW < -1 || cosW > 1) return { sunrise: null, sunset: null, noon: fromJulian(noon) };
  const w = Math.acos(cosW);
  const set = transit(J0 + (w + lw) / (2 * Math.PI) + n, m, l);
  const rise = noon - (set - noon);
  return { sunrise: fromJulian(rise), sunset: fromJulian(set), noon: fromJulian(noon) };
}

/** The next sunset after `now`, within a day, or null (polar night or day). */
export function nextSunset(now: number, lat: number, lon: number): number | null {
  for (const day of [0, 1]) {
    const t = sunTimes(now + day * DAY_MS, lat, lon).sunset;
    if (t !== null && t > now) return t;
  }
  return null;
}

/** Whether it's dark now: after sunset and before sunrise. */
export function isDark(now: number, lat: number, lon: number): boolean {
  const t = sunTimes(now, lat, lon);
  if (t.sunrise === null || t.sunset === null) {
    // Polar: dark if the sun is below the horizon at noon (winter), light otherwise.
    const month = new Date(now).getUTCMonth();
    const winter = lat > 0 ? month <= 1 || month >= 10 : month >= 4 && month <= 7;
    return winter;
  }
  return now < t.sunrise || now > t.sunset;
}
