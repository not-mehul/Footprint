import { describe, expect, it } from 'vitest';
import { destination } from '../../src/domain/geo';
import type { Coord } from '../../src/domain/model';
import { difficulty, highest, routeType, steepest, wayMix } from '../../src/domain/trail';
import { formatDms, formatLatLon, positionText, toOsGrid, toUtm } from '../../src/domain/coords';
import { lRoute } from './fixtures';

function leg(start: [number, number], bearing: number, metres: number, step = 25): Coord[] {
  const out: Coord[] = [];
  for (let m = 0; m <= metres; m += step) {
    const [lat, lon] = destination(start[0], start[1], bearing, m);
    out.push([lon, lat]);
  }
  return out;
}

describe('route type', () => {
  it('tells a loop, an out-and-back and a one-way route apart', () => {
    const start: [number, number] = [57.1, -3.6];
    const square: Coord[] = [];
    let at = start;
    for (const b of [0, 90, 180, 270]) {
      const side = leg(at, b, 1000);
      square.push(...(square.length ? side.slice(1) : side));
      const last = side[side.length - 1]!;
      at = [last[1], last[0]];
    }
    expect(routeType(square)).toBe('loop');

    const out = leg(start, 45, 2000);
    expect(routeType([...out, ...out.slice(0, -1).reverse()])).toBe('out-and-back');

    expect(routeType(lRoute())).toBe('one-way');
  });
});

describe('difficulty', () => {
  it('follows the Shenandoah rule', () => {
    // 5 miles and 1000 ft: √(2 × 1000 × 5) = 100, moderate.
    expect(difficulty(5 * 1609.344, 1000 / 3.28084)).toEqual({ level: 'moderate', score: 100 });
    expect(difficulty(3000, 50).level).toBe('easy');
    expect(difficulty(20000, 1500).level).toBe('hard');
  });
});

describe('profile', () => {
  const profile: [number, number][] = [];
  for (let d = 0; d <= 2000; d += 20) profile.push([d, d < 1000 ? 100 + d * 0.05 : d < 1200 ? 150 + (d - 1000) * 0.2 : 190]);

  it('finds the steepest stretch', () => {
    const s = steepest(profile)!;
    expect(s.grade).toBeCloseTo(0.2, 2);
    expect(s.from).toBeGreaterThanOrEqual(1000);
    expect(s.to).toBeLessThanOrEqual(1200);
  });

  it('finds the highest point', () => {
    expect(highest(profile)!.height).toBe(190);
    expect(steepest(profile.slice(0, 3))).toBeNull();
  });
});

describe('coordinates', () => {
  it('writes latitude and longitude', () => {
    expect(formatLatLon(57.12, -3.66)).toBe('57.12000° N, 3.66000° W');
    expect(formatDms(57.12, -3.66)).toBe('57° 07′ 12.0″ N, 3° 39′ 36.0″ W');
  });

  it('gives the Ordnance Survey grid reference', () => {
    // The Ordnance Survey's own worked example (in WGS84): TG 51409 13177.
    const [letters, e, n] = toOsGrid(52.658007, 1.716073)!.split(' ');
    expect(letters).toBe('TG');
    expect(Math.abs(Number(e) - 51409)).toBeLessThan(10);
    expect(Math.abs(Number(n) - 13177)).toBeLessThan(10);
    // Ben Nevis is in NN.
    expect(toOsGrid(56.79685, -5.0035)!.startsWith('NN 166')).toBe(true);
    // Greenwich is in TQ.
    expect(toOsGrid(51.4778, -0.0015)!.startsWith('TQ 38')).toBe(true);
    expect(toOsGrid(48.85, 2.35)).toBeNull();
  });

  it('gives UTM', () => {
    // The Eiffel Tower: 31U 448252 5411935.
    const u = toUtm(48.858222, 2.2945)!;
    expect(u.zone).toBe(31);
    expect(u.band).toBe('U');
    expect(Math.abs(u.easting - 448252)).toBeLessThan(3);
    expect(Math.abs(u.northing - 5411935)).toBeLessThan(3);
    expect(toUtm(-33.8568, 151.2153)!.band).toBe('H');
    expect(positionText(60, 5).utm!.startsWith('32V')).toBe(true);
  });
});

describe('way mix', () => {
  it('says what a route goes along', () => {
    const start: [number, number] = [57.1, -3.6];
    const route = leg(start, 0, 2000, 20);
    const toLL = (c: Coord): [number, number] => [c[0], c[1]];
    const path = leg(start, 0, 1000, 50).map(toLL);
    // A road beside the path for its first 500 m, 8 m away: the path still wins.
    const road = leg(destination(start[0], start[1], 90, 8), 0, 500, 50).map(toLL);
    const [tlat, tlon] = destination(start[0], start[1], 0, 1000);
    const track = leg([tlat, tlon], 0, 600, 50).map(toLL);
    const mix = wayMix(route, [
      { coords: path, cost: 1, kind: 'path', paved: false },
      { coords: road, cost: 2, kind: 'road', paved: true },
      { coords: track, cost: 1.05, kind: 'track' },
    ]);
    expect(mix.metres.path).toBeGreaterThan(950);
    expect(mix.metres.path).toBeLessThan(1050);
    expect(mix.metres.road).toBe(0);
    expect(mix.metres.track).toBeGreaterThan(550);
    expect(mix.metres['off-network']).toBeGreaterThan(350);
    expect(mix.unpaved).toBe(mix.metres.path);
    const total = Object.values(mix.metres).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(2000, -1);
  });
});
