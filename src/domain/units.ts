// ============================================================
// Numbers as a runner or hiker reads them: kilometres or miles, pace
// as minutes per unit, climb in metres or feet, time as h:mm:ss.
// Values are always stored in metres, seconds and milliseconds.
// ============================================================

export type Units = 'metric' | 'imperial';

export const METERS_PER_MILE = 1609.344;
export const FEET_PER_METER = 3.280839895;

export const splitUnit = (units: Units) => (units === 'metric' ? 1000 : METERS_PER_MILE);
export const distanceUnit = (units: Units) => (units === 'metric' ? 'km' : 'mi');
export const elevationUnit = (units: Units) => (units === 'metric' ? 'm' : 'ft');

/** "12.34" in the long unit; under 1 unit to two places, over 100 to one. */
export function distanceValue(meters: number, units: Units): string {
  const v = meters / splitUnit(units);
  return v >= 100 ? v.toFixed(1) : v.toFixed(2);
}

export const formatDistance = (meters: number, units: Units) => `${distanceValue(meters, units)} ${distanceUnit(units)}`;

/** A short distance, for "Turn left in 30 m" and "Off route by 52 m". */
export function shortDistance(meters: number, units: Units): string {
  if (units === 'metric') {
    if (meters < 1000) return `${Math.round(meters / 5) * 5} m`;
    return `${(meters / 1000).toFixed(1)} km`;
  }
  const feet = meters * FEET_PER_METER;
  if (feet < 1000) return `${Math.round(feet / 10) * 10} ft`;
  return `${(meters / METERS_PER_MILE).toFixed(1)} mi`;
}

export function elevationValue(meters: number, units: Units): string {
  return Math.round(units === 'metric' ? meters : meters * FEET_PER_METER).toLocaleString('en');
}

export const formatElevation = (meters: number, units: Units) => `${elevationValue(meters, units)} ${elevationUnit(units)}`;

/** h:mm:ss, or m:ss under an hour. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** "1 h 24 min", for lists; under a minute it reads as the clock does ("0:07"), never "0 min". */
export function formatDurationWords(ms: number): string {
  if (ms < 60_000) return formatDuration(ms);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Pace as m:ss per unit from a speed in m/s; "–:––" when there isn't one worth showing. */
export function formatPace(speedMps: number | null | undefined, units: Units): string {
  if (!speedMps || speedMps < 0.2) return '–:––';
  const secs = splitUnit(units) / speedMps;
  if (secs >= 100 * 60) return '–:––';
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

export const paceUnit = (units: Units) => (units === 'metric' ? '/km' : '/mi');

/** Pace from a split's length and time. */
export const splitPace = (meters: number, ms: number, units: Units) => formatPace(ms > 0 ? meters / (ms / 1000) : null, units);

/** Speed in km/h or mph. */
export function formatSpeed(speedMps: number | null | undefined, units: Units): string {
  if (!speedMps || speedMps < 0.05) return '0.0';
  return (units === 'metric' ? speedMps * 3.6 : (speedMps * 3600) / METERS_PER_MILE).toFixed(1);
}

export const speedUnit = (units: Units) => (units === 'metric' ? 'km/h' : 'mph');

/** "+8%", "−3%", or "0%". */
export function formatGrade(grade: number | null | undefined): string {
  if (grade === null || grade === undefined || !Number.isFinite(grade)) return '–';
  const pct = Math.round(grade * 100);
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
}

/** "Saturday 3 May" or "3 May 2025" when not this year. */
export function formatDay(t: number, now = Date.now()): string {
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('en-GB', sameYear ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatClock(t: number): string {
  return new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** "640 KB", "1.0 MB", "2.31 GB": a unit changes up at 1000 of the one below, so there's never a four-digit "1011 KB". */
export function formatBytes(bytes: number): string {
  const kb = bytes / 1024;
  const mb = kb / 1024;
  const gb = mb / 1024;
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (kb < 999.5) return `${Math.max(1, Math.round(kb))} KB`;
  if (mb < 999.5) return `${mb.toFixed(1)} MB`;
  return `${gb.toFixed(2)} GB`;
}

/** An elevation figure, or "–" when there are no heights to measure it from. */
export function formatClimb(meters: number | null | undefined, units: Units): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '–';
  return elevationValue(meters, units);
}

/** "+584 −127", or "–" with no heights (never "+0 −0"). */
export function signedClimb(gain: number, loss: number, hasHeights: boolean, units: Units): string {
  if (!hasHeights) return '–';
  return `+${elevationValue(gain, units)} −${elevationValue(loss, units)}`;
}

/** One label style for every figure: "Distance · km", "Pace · min/km", or just "Moving". */

/** The unit pace is read in, for labels: "min/km". */
export const paceLabel = (units: Units) => (units === 'metric' ? 'min/km' : 'min/mi');

/** Monday 00:00 of the week `t` falls in, local time. */
export function weekStart(t = Date.now()): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** A bearing as a direction in words: "north-east". */
export function compassWord(bearingDeg: number): string {
  return COMPASS[Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8]!;
}
