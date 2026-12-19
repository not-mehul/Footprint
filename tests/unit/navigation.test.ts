import { describe, expect, it } from 'vitest';
import { destination } from '../../src/domain/geo';
import { findTurns, RouteGuide, turnDirection, type GuideEvent } from '../../src/domain/navigation';
import { lRoute, wanderingTrack } from './fixtures';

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
    expect(guide.update(fix(lat, lon, 0))).toEqual([{ type: 'joined' }]);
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

  it('follows a route walked the other way round', () => {
    const route = lRoute();
    const guide = new RouteGuide(route);
    const events: GuideEvent[] = [];
    const back = [...route].reverse();
    back.forEach(([lon, lat], i) => events.push(...guide.update(fix(lat, lon, i * 10_000))));
    const said = events.map((e) => (e.type === 'turn' ? `turn:${e.turn.direction}` : e.type));
    // North then east, walked backwards: west, then a left turn south.
    expect(said).toEqual(['joined', 'turn:left', 'arrived']);
    expect(guide.state.direction).toBe(-1);
    expect(guide.state.remaining).toBeLessThan(30);
  });

  it('counts down the distance to go walking backwards', () => {
    const route = lRoute();
    const guide = new RouteGuide(route);
    const back = [...route].reverse();
    const remaining: number[] = [];
    back.forEach(([lon, lat], i) => {
      guide.update(fix(lat, lon, i * 10_000));
      remaining.push(guide.state.remaining);
    });
    expect(remaining[remaining.length - 1]!).toBeLessThan(remaining[3]!);
  });

  it('does not arrive at the start of a loop walked the other way', () => {
    // A square loop, 400 m a side, starting and ending at the same corner.
    const sq: [number, number][] = [];
    let [lat, lon] = [51.5, -0.12];
    for (const b of [0, 90, 180, 270])
      for (let m = 0; m < 400; m += 20) {
        sq.push([lon, lat]);
        [lat, lon] = destination(lat, lon, b, 20);
      }
    sq.push(sq[0]!);
    const guide = new RouteGuide(sq);
    const events: GuideEvent[] = [];
    [...sq].reverse().forEach(([lo, la], i) => {
      events.push(...guide.update(fix(la, lo, i * 10_000)));
      if (i === 10) expect(guide.state.arrived).toBe(false);
    });
    expect(events.filter((e) => e.type === 'arrived')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'turn').map((e) => e.type === 'turn' && e.turn.direction)).toEqual(['left', 'left', 'left']);
  });

  it('waits until the walker reaches the route before saying they are off it', () => {
    const guide = new RouteGuide(lRoute(), 40);
    // 600 m south of the start, walking towards it.
    for (let m = 600; m > 100; m -= 50) {
      const [lat, lon] = destination(51.5, -0.12, 180, m);
      expect(guide.update(fix(lat, lon, (600 - m) * 1000)).some((e) => e.type === 'off-route')).toBe(false);
    }
    expect(guide.state.joined).toBe(false);
    expect(guide.state.approach?.toStart).toBe(true);
    expect(guide.state.approach?.distance).toBeCloseTo(150, -1);
    expect(Math.abs(guide.state.approach!.bearing)).toBeLessThan(5);
    const [lat, lon] = destination(51.5, -0.12, 0, 10);
    expect(guide.update(fix(lat, lon, 1_000_000))).toEqual([{ type: 'joined' }]);
    expect(guide.state.approach).toBeNull();
  });

  it('turns round with a walker who heads back', () => {
    const guide = new RouteGuide(lRoute(1000, 0));
    for (let m = 0; m <= 500; m += 10) {
      const [lat, lon] = destination(51.5, -0.12, 0, m);
      guide.update(fix(lat, lon, m * 1000));
    }
    expect(guide.state.direction).toBe(1);
    for (let m = 490; m >= 400; m -= 10) {
      const [lat, lon] = destination(51.5, -0.12, 0, m);
      guide.update(fix(lat, lon, 600_000 + (500 - m) * 1000));
    }
    expect(guide.state.direction).toBe(-1);
    expect(guide.state.remaining).toBeLessThan(450);
  });

  it('finds no bends in a track recorded with a little GPS wander', () => {
    for (const seed of [7, 11, 13, 17, 19]) expect(findTurns(wanderingTrack(5, seed))).toEqual([]);
  });
});

