import { describe, expect, it } from 'vitest';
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
