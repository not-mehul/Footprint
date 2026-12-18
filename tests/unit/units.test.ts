import { describe, expect, it } from 'vitest';
import { formatDuration, formatElevation, formatGrade, formatPace, shortDistance, distanceValue } from '../../src/domain/units';
import { countTiles, latToTileY, lonToTileX, tileBounds, tilesAlongRoute } from '../../src/domain/tiles';
import { lRoute } from './fixtures';

describe('units', () => {
  it('formats pace, distance and climb', () => {
    expect(formatPace(1000 / 330, 'metric')).toBe('5:30');
    expect(formatPace(0, 'metric')).toBe('–:––');
    expect(formatPace(1609.344 / 480, 'imperial')).toBe('8:00');
    expect(distanceValue(12345, 'metric')).toBe('12.35');
    expect(formatElevation(100, 'imperial')).toBe('328 ft');
    expect(shortDistance(32, 'metric')).toBe('30 m');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatGrade(0.083)).toBe('+8%');
    expect(formatGrade(-0.03)).toBe('−3%');
  });
});

describe('tiles', () => {
  it('converts to tiles and back', () => {
    const x = lonToTileX(8.5, 12);
    const y = latToTileY(46.5, 12);
    const [w, s, e, n] = tileBounds({ z: 12, x, y });
    expect(8.5).toBeGreaterThanOrEqual(w);
    expect(8.5).toBeLessThan(e);
    expect(46.5).toBeGreaterThanOrEqual(s);
    expect(46.5).toBeLessThan(n);
  });
  it('counts and walks a corridor', () => {
    expect(countTiles([8, 46, 8.1, 46.1], 10, 10)).toBeGreaterThanOrEqual(1);
    const corridor = tilesAlongRoute(lRoute(2000, 2000), 200, 13, 15);
    const box = countTiles([-0.12, 51.5, -0.091, 51.518], 13, 15);
    expect(corridor.length).toBeGreaterThan(0);
    expect(corridor.length).toBeLessThanOrEqual(box);
    expect(new Set(corridor.map((t) => `${t.z}/${t.x}/${t.y}`)).size).toBe(corridor.length);
  });
});
