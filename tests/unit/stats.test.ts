import { describe, expect, it } from 'vitest';
import { computeStats, lineClimb, StatsAccumulator, thinProfile } from '../../src/domain/stats';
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

  it('measures a route line with hysteresis', () => {
    expect(lineClimb([100, 101, 100, 105, 110, 108, 103])).toEqual({ gain: 10, loss: 7 });
    expect(lineClimb([null, 5, undefined, 20])).toEqual({ gain: 15, loss: 0 });
  });
});
