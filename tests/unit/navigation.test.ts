import { describe, expect, it } from 'vitest';
import { destination } from '../../src/domain/geo';
import { findTurns, RouteGuide, turnDirection, type GuideEvent } from '../../src/domain/navigation';
import { lRoute } from './fixtures';

const fix = (lat: number, lon: number, t: number, accuracy = 5) => ({ latitude: lat, longitude: lon, accuracyMeters: accuracy, timestamp: t });

describe('navigation', () => {
  it('finds the right turn of an L', () => {
    const turns = findTurns(lRoute());
    expect(turns).toHaveLength(1);
    expect(turns[0]!.direction).toBe('right');
    expect(turns[0]!.along).toBeGreaterThan(470);
    expect(turns[0]!.along).toBeLessThan(530);
  });

  it('names turns by angle', () => {
    expect(turnDirection(-50)).toBe('slight-left');
    expect(turnDirection(90)).toBe('right');
    expect(turnDirection(-130)).toBe('sharp-left');
    expect(turnDirection(170)).toBe('u-turn');
  });

  it('calls the turn about 30 m before it, once', () => {
    const guide = new RouteGuide(lRoute());
    const events: GuideEvent[] = [];
    for (let m = 0; m <= 500; m += 5) {
      const [lat, lon] = destination(51.5, -0.12, 0, m);
      events.push(...guide.update(fix(lat, lon, m * 1000)));
    }
    const turns = events.filter((e) => e.type === 'turn');
    expect(turns).toHaveLength(1);
    expect(turns[0]!.type === 'turn' && turns[0]!.distance).toBeLessThanOrEqual(30);
  });

  it('raises off-route after two fixes beyond the threshold, and clears it', () => {
    const guide = new RouteGuide(lRoute(), 40);
    const [lat, lon] = destination(51.5, -0.12, 0, 200);
    expect(guide.update(fix(lat, lon, 0))).toEqual([]);
    const [olat, olon] = destination(lat, lon, 270, 60);
    expect(guide.update(fix(olat, olon, 1000))).toEqual([]);
    const second = guide.update(fix(olat, olon, 2000));
    expect(second[0]?.type).toBe('off-route');
    expect(guide.state.offRoute).toBe(true);
    // 35 m off is inside the threshold but not inside the hysteresis band: still off.
    const [mlat, mlon] = destination(lat, lon, 270, 35);
    expect(guide.update(fix(mlat, mlon, 3000))).toEqual([]);
    expect(guide.update(fix(lat, lon, 4000))[0]?.type).toBe('back-on-route');
  });

  it('ignores a single wild fix and vague fixes', () => {
    const guide = new RouteGuide(lRoute(), 40);
    const [lat, lon] = destination(51.5, -0.12, 0, 100);
    guide.update(fix(lat, lon, 0));
    const [olat, olon] = destination(lat, lon, 90, 200);
    guide.update(fix(olat, olon, 1000));
    guide.update(fix(lat, lon, 2000));
    guide.update(fix(olat, olon, 3000, 150));
    guide.update(fix(olat, olon, 4000, 150));
    expect(guide.state.offRoute).toBe(false);
  });

  it('keeps to the right leg of an out-and-back', () => {
    const out = lRoute(1000, 0);
    const route = [...out, ...[...out].reverse().slice(1)];
    const guide = new RouteGuide(route);
    for (let m = 0; m <= 1000; m += 20) {
      const [lat, lon] = destination(51.5, -0.12, 0, m);
      guide.update(fix(lat, lon, m * 100));
    }
    for (let m = 980; m >= 500; m -= 20) {
      const [lat, lon] = destination(51.5, -0.12, 0, m);
      guide.update(fix(lat, lon, 200_000 + (1000 - m) * 100));
    }
    expect(guide.state.along).toBeGreaterThan(1400);
    expect(guide.state.remaining).toBeLessThan(600);
  });

  it('says arrived at the end', () => {
    const guide = new RouteGuide(lRoute());
    const route = lRoute();
    const events: GuideEvent[] = [];
    route.forEach(([lon, lat], i) => events.push(...guide.update(fix(lat, lon, i * 10_000))));
    expect(events.some((e) => e.type === 'arrived')).toBe(true);
  });
});
