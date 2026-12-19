import { describe, expect, it } from 'vitest';
import { computeStats, estimateMs, lineClimb, linesClimb, recentRunSpeed, StatsAccumulator, thinProfile, remainingMs } from '../../src/domain/stats';
import { walk } from './fixtures';

describe('stats', () => {
  it('measures a steady run', () => {
    const pts = walk({ speed: 3, seconds: 600 });
    const { stats, splits } = computeStats(pts, 'run');
    expect(stats.distance).toBeGreaterThan(1780);
    expect(stats.distance).toBeLessThan(1810);
    expect(stats.elapsedMs).toBe(600_000);
    expect(stats.movingMs).toBeGreaterThan(590_000);
    expect(stats.averageSpeed).toBeCloseTo(3, 0);
    expect(splits).toHaveLength(2);
    expect(splits[0]!.complete).toBe(true);
    // 1 km at 3 m/s is 5:33.
    expect(splits[0]!.ms / 1000).toBeGreaterThan(320);
    expect(splits[0]!.ms / 1000).toBeLessThan(345);
    expect(splits[1]!.complete).toBe(false);
  });

  it('does not count GPS wander while standing still', () => {
    const t0 = 1_700_000_000_000;
    const acc = new StatsAccumulator('hike');
    for (let i = 0; i < 300; i++) {
      // ±4 m of scribble around one spot, 10 m accuracy.
      const jitter = (i % 7) - 3;
      acc.add({ sessionId: 's', timestamp: t0 + i * 1000, latitude: 46.5 + jitter * 0.00003, longitude: 8 + ((i * 3) % 5 - 2) * 0.00004, altitudeMeters: 1200 + (i % 3), accuracyMeters: 10, speedMps: 0, segment: 0 });
    }
    const s = acc.snapshot();
    expect(s.distance).toBeLessThan(20);
    expect(s.movingMs).toBeLessThan(30_000);
    expect(s.gain).toBe(0);
  });

  it('counts a climb and its grade', () => {
    const pts = walk({ speed: 1.2, seconds: 900, climbPerMeter: 0.1 });
    const acc = new StatsAccumulator('hike', 1000, true);
    for (const p of pts) acc.add(p);
    const s = acc.snapshot();
    // ~1080 m at 10% → ~108 m of climb.
    expect(s.gain).toBeGreaterThan(95);
    expect(s.gain).toBeLessThan(112);
    expect(s.loss).toBe(0);
    expect(s.grade).toBeCloseTo(0.1, 1);
  });

  it('leaves pauses out of elapsed time and distance', () => {
    const a = walk({ speed: 3, seconds: 100, segment: 0 });
    const last = a[a.length - 1]!;
    const b = walk({ speed: 3, seconds: 100, segment: 1, t0: last.timestamp + 600_000, start: [last.latitude + 0.01, last.longitude] });
    const { stats } = computeStats([...a, ...b], 'run');
    expect(stats.elapsedMs).toBe(200_000);
    expect(stats.distance).toBeLessThan(620);
  });

  it('ignores poor fixes and glitches', () => {
    const pts = walk({ speed: 3, seconds: 120 });
    pts[60] = { ...pts[60]!, latitude: pts[60]!.latitude + 0.01 };
    const { stats } = computeStats(pts, 'run');
    expect(stats.distance).toBeLessThan(380);
    const vague = walk({ speed: 3, seconds: 60, accuracy: 80 });
    expect(computeStats(vague, 'run').stats.distance).toBe(0);
  });

  it('splits in miles', () => {
    const { splits } = computeStats(walk({ speed: 4, seconds: 900 }), 'run', 1609.344);
    expect(splits.filter((s) => s.complete)).toHaveLength(2);
  });

  it('thins a long profile, keeping the peak', () => {
    const profile = Array.from({ length: 5000 }, (_, i) => [i, i === 2500 ? 999 : Math.sin(i / 100) * 10] as [number, number]);
    const thin = thinProfile(profile, 400);
    expect(thin.length).toBeLessThanOrEqual(402);
    expect(Math.max(...thin.map((p) => p[1]))).toBe(999);
  });

  it('measures a route line with hysteresis, ignoring jitter', () => {
    const flat = Array.from({ length: 200 }, (_, i) => 100 + (i % 2 ? 1.5 : -1.5));
    expect(lineClimb(flat)).toEqual({ gain: 0, loss: 0 });
    const up = Array.from({ length: 200 }, (_, i) => 100 + i);
    expect(lineClimb(up).gain).toBeGreaterThan(190);
    expect(lineClimb([null, undefined])).toEqual({ gain: 0, loss: 0 });
    expect(linesClimb([[null, undefined]]).hasHeights).toBe(false);
  });

  it('counts the climb right up to the finish', () => {
    // Down from 800 m to 600 m, then back up to 734 m: the last climb ends
    // the line, where smoothing used to leave part of it uncounted.
    const down = Array.from({ length: 40 }, (_, i) => 800 - i * 5);
    const up = Array.from({ length: 27 }, (_, i) => 605 + i * 5).concat([734]);
    const { gain, loss } = lineClimb([...down, ...up]);
    expect(loss).toBeGreaterThan(180);
    expect(gain - loss).toBeCloseTo(734 - 800, 6);
  });

  it('gives a route and an activity from the same line the same climb', () => {
    // A noisy climb and descent, as GPS heights in a GPX file come.
    const noise = (i: number) => Math.sin(i * 1.7) * 2.5 + Math.cos(i * 0.31) * 1.2;
    const up = walk({ speed: 1.2, seconds: 1800, everyMs: 5000, climbPerMeter: 0.12 });
    const pts = up.map((p, i) => ({ ...p, altitudeMeters: (i < up.length / 2 ? p.altitudeMeters! : 2 * up[Math.floor(up.length / 2)]!.altitudeMeters! - p.altitudeMeters!) + noise(i) }));
    const activity = computeStats(pts, 'hike').stats;
    const route = linesClimb([pts.map((p) => p.altitudeMeters)]);
    expect(activity.gain).toBeGreaterThan(100);
    expect(route.gain).toBeCloseTo(activity.gain, 6);
    expect(route.loss).toBeCloseTo(activity.loss, 6);
  });
});

describe('route time estimates', () => {
  it('times a hike by Naismith’s rule', () => {
    // 10 km and 600 m of climb: two hours and one more.
    expect(estimateMs(10_000, 600, 'hike')).toBeCloseTo(3 * 3600_000, -3);
  });

  it('times a run at the runner’s recent pace, or 6:00/km without one', () => {
    expect(estimateMs(10_000, 300, 'run')).toBeCloseTo(3600_000, -3);
    expect(estimateMs(10_000, 0, 'run', 10_000 / 3000)).toBeCloseTo(3000_000, -3);
    const runs = [
      { type: 'run' as const, totalDistanceMeters: 5000, movingTimeMs: 1500_000, startTime: 2 },
      { type: 'run' as const, totalDistanceMeters: 5000, movingTimeMs: 1500_000, startTime: 1 },
      { type: 'hike' as const, totalDistanceMeters: 9000, movingTimeMs: 9000_000, startTime: 3 },
    ];
    expect(recentRunSpeed(runs)).toBeCloseTo(10_000 / 3000, 6);
    expect(recentRunSpeed([])).toBeNull();
  });
});

describe('time left on a route', () => {
  it('uses the rule until enough is done, then the walker’s own form', () => {
    const left = { distanceM: 5000, climbM: 0 };
    expect(remainingMs(left, { distanceM: 200, climbM: 0, movingMs: 120_000 }, 'hike')).toBeCloseTo(3_600_000, -3);
    // 5 km done in 1 h 30 (the rule says 1 h): half as slow again for the rest.
    expect(remainingMs(left, { distanceM: 5000, climbM: 0, movingMs: 5_400_000 }, 'hike')).toBeCloseTo(5_400_000, -3);
    // Wildly fast or slow form is held within reason.
    expect(remainingMs(left, { distanceM: 5000, climbM: 0, movingMs: 600_000 }, 'hike')).toBeCloseTo(1_440_000, -3);
  });
});
