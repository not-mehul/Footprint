import { describe, expect, it } from 'vitest';
import { batteryLeftMs, batteryWords } from '../../src/domain/battery';
import { defaultBackBy, timeToday, tripMessage } from '../../src/domain/trip';
import { destination } from '../../src/domain/geo';
import type { Session, TrackPoint } from '../../src/domain/model';
import { bestEffort, byMonth, byYear, followedRoute, joinPoints, records, splitPoints, totals, trimPoints } from '../../src/domain/record';

/** A run due north at `mps`, a fix a second, from 57.1 N. */
function run(seconds: number, mps: (t: number) => number, id = 's', segmentAt: number | null = null, start = 0): TrackPoint[] {
  const out: TrackPoint[] = [];
  let lat = 57.1;
  const lon = -3.6;
  for (let t = 0; t <= seconds; t++) {
    if (t > 0) [lat] = destination(lat, lon, 0, mps(t));
    out.push({ sessionId: id, timestamp: start + t * 1000, latitude: lat, longitude: lon, altitudeMeters: null, accuracyMeters: 5, speedMps: mps(t), segment: segmentAt !== null && t >= segmentAt ? 1 : 0 });
  }
  return out;
}

const session = (over: Partial<Session>): Session => ({
  id: 'x', name: 'x', type: 'run', status: 'done', startTime: Date.UTC(2026, 4, 3), endTime: null, totalDistanceMeters: 0, movingTimeMs: 0, elapsedTimeMs: 0,
  elevationGainMeters: 0, elevationLossMeters: 0, routeId: null, syncedToHealthConnect: false, barometric: false, note: '', updatedAt: 0, ...over,
});

describe('your record', () => {
  it('finds the fastest 5 km inside a longer run', () => {
    // 3 m/s for the first 1000 s, then 4 m/s: the fastest 5 km is the last 1250 s.
    const pts = run(3000, (t) => (t <= 1000 ? 3 : 4));
    const ms = bestEffort(pts, 5000)!;
    expect(ms / 1000).toBeGreaterThan(1245);
    expect(ms / 1000).toBeLessThan(1255);
    expect(bestEffort(pts, 50_000)).toBeNull();
  });

  it('a pause is not counted as time', () => {
    const pts = run(2000, () => 3, 's', 1000);
    // A ten-minute pause between the segments.
    for (const p of pts) if (p.segment === 1) p.timestamp += 600_000;
    const ms = bestEffort(pts, 5000)!;
    expect(ms / 1000).toBeLessThan(1700);
  });

  it('adds up totals, months and years', () => {
    const a = session({ id: 'a', totalDistanceMeters: 5000, movingTimeMs: 1, elevationGainMeters: 10, startTime: new Date(2026, 0, 5).getTime() });
    const b = session({ id: 'b', type: 'hike', totalDistanceMeters: 12000, elevationGainMeters: 600, startTime: new Date(2026, 6, 5).getTime() });
    const c = session({ id: 'c', totalDistanceMeters: 8000, startTime: new Date(2024, 6, 5).getTime() });
    expect(totals([a, b, c], 'all', 2026)).toMatchObject({ count: 2, distance: 17000, climb: 610 });
    expect(totals([a, b, c], 'run')).toMatchObject({ count: 2, distance: 13000 });
    const months = byMonth([a, b, c], 2026);
    expect(months[0]).toBe(5000);
    expect(months[6]).toBe(12000);
    expect(byYear([a, b, c], 'all', 2026)).toEqual([{ year: 2024, meters: 8000 }, { year: 2025, meters: 0 }, { year: 2026, meters: 17000 }]);
    const r = records([{ ...a, bests: { '5000': 1500_000 } }, b, { ...c, bests: { '5000': 1400_000 } }], 'all');
    expect(r.longest?.id).toBe('b');
    expect(r.mostClimb?.id).toBe('b');
    expect(r.fastest['5000']?.session.id).toBe('c');
    expect(records([a, b, c], 'all', 2026).fastest['5000']).toBeUndefined();
  });

  it('tells when an activity went along a route', () => {
    const line = run(1000, () => 3).map((p) => [p.longitude, p.latitude] as [number, number]);
    const shape = line.filter((_, i) => i % 50 === 0);
    expect(followedRoute(shape, 3000, line, 3000)).toBe(true);
    // Walked the other way round.
    expect(followedRoute([...shape].reverse(), 3000, line, 3000)).toBe(true);
    // Somewhere else: a line 1 km east.
    const east = shape.map(([lon, lat]) => [destination(lat, lon, 90, 1000)[1], lat] as [number, number]);
    expect(followedRoute(east, 3000, line, 3000)).toBe(false);
    // Much shorter.
    expect(followedRoute(shape.slice(0, 5), 1000, line, 3000)).toBe(false);
  });

  it('trims, splits and joins points', () => {
    const pts = run(100, () => 3);
    expect(trimPoints(pts, 10, 90)).toHaveLength(81);
    const [a, b] = splitPoints(pts, 40, 'a', 'b');
    expect(a).toHaveLength(41);
    expect(b[0]!.timestamp).toBe(a[a.length - 1]!.timestamp);
    expect(b.every((p) => p.sessionId === 'b')).toBe(true);
    const later = run(50, () => 3, 'y', 20, 500_000);
    const joined = joinPoints(later, pts, 'j');
    expect(joined).toHaveLength(152);
    expect(joined[0]!.timestamp).toBe(0);
    // The later activity's segments come after the earlier's: 0, then 1 and 2.
    expect([...new Set(joined.map((p) => p.segment))]).toEqual([0, 1, 2]);
    expect(joined.every((p) => p.sessionId === 'j')).toBe(true);
    // Split, then joined again: one line, as it was.
    const again = joinPoints(b, a, 'k');
    expect(again).toHaveLength(101);
    expect(new Set(again.map((p) => p.segment)).size).toBe(1);
  });
});

describe('the battery', () => {
  const MIN = 60_000;
  it('says how long it lasts at the recent rate', () => {
    // 1% every 3 minutes from 80%: 80 × 3 min = 4 h left at 80%... at the last reading, 70% → 3.5 h.
    const r = Array.from({ length: 11 }, (_, i) => ({ t: i * 3 * MIN, level: 0.8 - i * 0.01, charging: false }));
    expect(batteryLeftMs(r)! / 3_600_000).toBeCloseTo(3.5, 1);
    expect(batteryWords(batteryLeftMs(r)!)).toBe('about 3½ h');
  });

  it('waits for a real drop, and says nothing while charging', () => {
    expect(batteryLeftMs([{ t: 0, level: 0.8, charging: false }, { t: 20 * MIN, level: 0.795, charging: false }])).toBeNull();
    expect(batteryLeftMs([{ t: 0, level: 0.8, charging: false }, { t: 5 * MIN, level: 0.7, charging: false }])).toBeNull();
    expect(batteryLeftMs([{ t: 0, level: 0.8, charging: false }, { t: 20 * MIN, level: 0.7, charging: true }])).toBeNull();
    expect(batteryWords(20 * MIN)).toBe('about 20 min');
  });
});

describe('the trip plan', () => {
  it('gives a time to be back by with a margin, on the quarter hour', () => {
    const start = new Date(2026, 5, 1, 9, 5).getTime();
    expect(new Date(defaultBackBy(start, 3 * 3_600_000)).getHours()).toBe(13);
    expect(new Date(defaultBackBy(start, 3 * 3_600_000)).getMinutes()).toBe(15);
    // 8 h: a quarter of it, 2 h.
    expect(new Date(defaultBackBy(start, 8 * 3_600_000)).getHours()).toBe(19);
  });
  it('reads a clock time as today, or tomorrow when it has passed', () => {
    const now = new Date(2026, 5, 1, 22, 0).getTime();
    expect(new Date(timeToday('23:30', now)!).getDate()).toBe(1);
    expect(new Date(timeToday('06:00', now)!).getDate()).toBe(2);
    expect(timeToday('nope', now)).toBeNull();
  });
  it('says what, where and when', () => {
    const m = tripMessage({ name: 'Cairn loop', distance: '6.8 km', climb: '565 m', duration: '3 h', start: '09:00', backBy: '13:15', startAt: [57.1, -3.6] });
    expect(m).toContain('back by 13:15');
    expect(m).toContain('mlat=57.10000&mlon=-3.60000');
  });
});
