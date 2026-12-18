import { describe, expect, it } from 'vitest';
import { formatBytes, formatClimb, formatDuration, formatDurationWords, formatElevation, formatGrade, formatPace, shortDistance, distanceValue, signedClimb, statLabel } from '../../src/domain/units';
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

describe('display formatting', () => {
  it('never shows "+0 −0" for a line with no heights', () => {
    expect(signedClimb(0, 0, false, 'metric')).toBe('–');
    expect(signedClimb(13, 127, true, 'metric')).toBe('+13 −127');
    expect(formatClimb(null, 'metric')).toBe('–');
    expect(formatClimb(584.4, 'metric')).toBe('584');
  });

  it('never reads a short activity as "0 min"', () => {
    expect(formatDurationWords(7000)).toBe('0:07');
    expect(formatDurationWords(0)).toBe('0:00');
    expect(formatDurationWords(89_000)).toBe('1 min');
    expect(formatDurationWords(84 * 60_000)).toBe('1 h 24 min');
  });

  it('changes byte units up at 1000', () => {
    expect(formatBytes(1011 * 1024)).toBe('1.0 MB');
    expect(formatBytes(640 * 1024)).toBe('640 KB');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1000)).toBe('1 KB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.50 GB');
  });

  it('labels every figure the same way', () => {
    expect(statLabel('Distance', 'km')).toBe('Distance · km');
    expect(statLabel('Moving')).toBe('Moving');
  });
});
