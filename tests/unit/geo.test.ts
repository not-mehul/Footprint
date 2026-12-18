import { describe, expect, it } from 'vitest';
import { bearing, cumulativeDistances, destination, distance, lineLength, pointAlong, projectOnLine, resample, simplify, turnAngle } from '../../src/domain/geo';
import type { Coord } from '../../src/domain/model';

describe('geo', () => {
  it('measures a degree of latitude as about 111 km', () => {
    expect(distance(0, 0, 1, 0)).toBeCloseTo(111_195, -2);
  });
  it('goes and comes back with destination and bearing', () => {
    const [lat, lon] = destination(46.5, 8.0, 60, 1500);
    expect(distance(46.5, 8.0, lat, lon)).toBeCloseTo(1500, 3);
    expect(bearing(46.5, 8.0, lat, lon)).toBeCloseTo(60, 1);
  });
  it('signs turns: right positive, left negative, across north', () => {
    expect(turnAngle(350, 20)).toBeCloseTo(30);
    expect(turnAngle(20, 350)).toBeCloseTo(-30);
    expect(turnAngle(0, 180)).toBe(180);
  });
  it('projects a point onto the nearest segment', () => {
    const line: Coord[] = [[0, 0], [0, 0.01], [0.01, 0.01]];
    const cum = cumulativeDistances(line);
    const [lat, lon] = destination(0.005, 0, 90, 30);
    const p = projectOnLine(lat, lon, line, cum)!;
    expect(p.index).toBe(0);
    expect(p.distance).toBeCloseTo(30, 0);
    expect(p.along).toBeCloseTo(cum[1]! / 2, -1);
  });
  it('finds points along a line and resamples evenly', () => {
    const line: Coord[] = [[0, 0], [0, 0.01]];
    const cum = cumulativeDistances(line);
    const half = pointAlong(line, cum, cum[1]! / 2)!;
    expect(half.point[1]).toBeCloseTo(0.005, 6);
    expect(half.bearing).toBeCloseTo(0);
    const pts = resample(line, 100);
    expect(pts.length).toBe(Math.ceil(cum[1]! / 100) + 1);
  });
  it('simplifies a straight line to its ends and keeps a corner', () => {
    const straight: Coord[] = Array.from({ length: 20 }, (_, i) => [0, i * 0.0001]);
    expect(simplify(straight, 1)).toHaveLength(2);
    const corner: Coord[] = [[0, 0], [0, 0.001], [0, 0.002], [0.001, 0.002], [0.002, 0.002]];
    expect(simplify(corner, 1)).toEqual([[0, 0], [0, 0.002], [0.002, 0.002]]);
    expect(lineLength(simplify(corner, 1))).toBeCloseTo(lineLength(corner), 3);
  });
});
