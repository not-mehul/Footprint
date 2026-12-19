import { describe, expect, it } from 'vitest';
import { destination, lineLength } from '../../src/domain/geo';
import type { Coord, PlanLeg } from '../../src/domain/model';
import { closeLoop, insertPoint, legsFromLine, movePoint, outAndBack, removePoint, reverseLegs, setLegMode, straightLeg } from '../../src/domain/planEdit';
import { lRoute } from './fixtures';

const pt = (north: number, east: number): [number, number] => {
  const [lat, lon] = destination(57.1, -3.6, 0, north);
  const [lat2, lon2] = destination(lat, lon, 90, east);
  return [lon2, lat2];
};

function plan(): PlanLeg[] {
  const a = pt(0, 0);
  const b = pt(500, 0);
  const c = pt(500, 500);
  return [{ to: a, mode: 'trail', coordinates: [a] }, { ...straightLeg(a, b), mode: 'trail' }, straightLeg(b, c)];
}

describe('planner edits', () => {
  it('moving a point redraws the legs either side of it', () => {
    expect(movePoint(plan(), 1, pt(600, 0)).dirty).toEqual([1, 2]);
    const start = movePoint(plan(), 0, pt(-50, 0));
    expect(start.dirty).toEqual([1]);
    expect(start.legs[0]!.coordinates).toEqual([pt(-50, 0)]);
    expect(movePoint(plan(), 2, pt(500, 600)).dirty).toEqual([2]);
  });

  it('inserting a point splits a leg where tapped, keeping its line', () => {
    const p = plan();
    const e = insertPoint(p, 1, pt(250, 20));
    expect(e.dirty).toEqual([]);
    expect(e.legs).toHaveLength(4);
    expect(e.legs[1]!.to[1]).toBeCloseTo(pt(250, 0)[1], 4);
    expect(lineLength(e.legs[1]!.coordinates) + lineLength(e.legs[2]!.coordinates)).toBeCloseTo(lineLength(p[1]!.coordinates), 0);
    expect(e.legs[2]!.mode).toBe('trail');
  });

  it('removing a point joins its legs, or moves the start on', () => {
    const mid = removePoint(plan(), 1);
    expect(mid.legs).toHaveLength(2);
    expect(mid.dirty).toEqual([1]);
    const first = removePoint(plan(), 0);
    expect(first.legs[0]!.coordinates).toEqual([pt(500, 0)]);
    expect(first.dirty).toEqual([]);
    expect(removePoint(plan(), 2).legs).toHaveLength(2);
  });

  it('switches a leg between trail and straight', () => {
    expect(setLegMode(plan(), 2, 'trail').dirty).toEqual([2]);
    expect(setLegMode(plan(), 2, 'free').dirty).toEqual([]);
  });

  it('closes the loop, goes out and back, and turns round', () => {
    const loop = closeLoop(plan(), 'free');
    expect(loop.legs).toHaveLength(4);
    expect(loop.legs[3]!.to).toEqual(pt(0, 0));
    expect(loop.dirty).toEqual([3]);
    expect(closeLoop(loop.legs, 'free').dirty).toEqual([]);

    const oab = outAndBack(plan());
    expect(oab.legs).toHaveLength(5);
    expect(oab.legs[4]!.to).toEqual(pt(0, 0));
    expect(lineLength(oab.legs.flatMap((l) => l.coordinates))).toBeCloseTo(2 * lineLength(plan().flatMap((l) => l.coordinates)), -1);

    const rev = reverseLegs(plan());
    expect(rev.legs[0]!.to).toEqual(pt(500, 500));
    expect(rev.legs[2]!.to).toEqual(pt(0, 0));
  });

  it('makes a kept line into legs to edit, keeping the line exactly', () => {
    const line: Coord[] = lRoute(2000, 2000);
    const legs = legsFromLine(line, (s) => (s.length > 3 ? 'trail' : 'free'));
    expect(legs[0]!.coordinates).toHaveLength(1);
    // A point at the corner, and the line unchanged end to end.
    expect(legs.some((l) => Math.abs(l.to[1] - line[40]![1]) < 1e-9 && Math.abs(l.to[0] - line[40]![0]) < 1e-9)).toBe(true);
    const joined = legs.slice(1).flatMap((l, i) => (i ? l.coordinates.slice(1) : l.coordinates));
    expect(joined).toEqual(line);
    expect(legs.length).toBeLessThanOrEqual(61);
  });
});
