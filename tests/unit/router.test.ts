import { describe, expect, it } from 'vitest';
import { lineLength } from '../../src/domain/geo';
import { buildGraph, clipLine, routeBetween, snapToGraph, wayCost } from '../../src/domain/router';

describe('offline router', () => {
  // A square of paths, 0.01° a side, with a road cutting across the middle.
  const a: [number, number] = [8, 46];
  const b: [number, number] = [8.01, 46];
  const c: [number, number] = [8.01, 46.01];
  const d: [number, number] = [8, 46.01];
  const lines = [
    { coords: [a, b], cost: 1 },
    { coords: [b, c], cost: 1 },
    { coords: [c, d], cost: 1 },
    { coords: [d, a], cost: 1 },
  ];

  it('follows the paths around a corner', () => {
    const g = buildGraph(lines);
    const path = routeBetween(g, [8.0001, 45.9999], [8.0099, 46.0099])!;
    expect(path).not.toBeNull();
    expect(path.length).toBeGreaterThanOrEqual(3);
    // Via one corner: about two sides.
    expect(lineLength(path)).toBeGreaterThan(1800);
    expect(lineLength(path)).toBeLessThan(2000);
  });

  it('prefers a path over a cheaper-looking road', () => {
    const g = buildGraph([...lines, { coords: [a, c], cost: 4 }]);
    const path = routeBetween(g, a, c)!;
    expect(path.length).toBeGreaterThanOrEqual(3);
    const g2 = buildGraph([...lines, { coords: [a, c], cost: 1 }]);
    expect(routeBetween(g2, a, c)).toHaveLength(2);
  });

  it('joins lines cut apart at a tile edge', () => {
    const g = buildGraph([
      { coords: [[8, 46], [8, 46.005]], cost: 1 },
      { coords: [[8.00001, 46.00501], [8, 46.01]], cost: 1 },
    ]);
    expect(routeBetween(g, [8, 46], [8, 46.01])).not.toBeNull();
  });

  it('gives up when nothing is near or connected', () => {
    const g = buildGraph([{ coords: [a, b], cost: 1 }, { coords: [c, d], cost: 1 }]);
    expect(routeBetween(g, a, c)).toBeNull();
    expect(snapToGraph(g, 9, 47)).toBeNull();
  });

  it('weighs OpenMapTiles classes', () => {
    expect(wayCost('path')).toBe(1);
    expect(wayCost('motorway')).toBeNull();
    expect(wayCost('secondary')!).toBeGreaterThan(wayCost('track')!);
  });
});

describe('clipLine', () => {
  it('cuts a line at the tile edge, so neighbouring tiles meet', () => {
    const parts = clipLine(
      [
        [-50, 100],
        [100, 100],
        [100, 5000],
      ],
      4096,
    );
    expect(parts).toEqual([
      [
        [0, 100],
        [100, 100],
        [100, 4096],
      ],
    ]);
  });

  it('splits a line that leaves and comes back', () => {
    const parts = clipLine(
      [
        [10, 10],
        [10, -100],
        [20, -100],
        [20, 10],
      ],
      100,
    );
    expect(parts).toHaveLength(2);
    expect(parts[0]).toEqual([
      [10, 10],
      [10, 0],
    ]);
    expect(parts[1]).toEqual([
      [20, 0],
      [20, 10],
    ]);
  });

  it('drops a line wholly outside', () => {
    expect(clipLine([[-5, -5], [-1, -9]], 100)).toEqual([]);
  });
});
