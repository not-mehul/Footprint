// ============================================================
// The planner's edits, as plain functions on its legs. A plan is a list
// of legs: the first holds only the start point; each after it runs from
// the point before to its own `to`. An edit returns the new legs and
// which of them need drawing again (finding the trail, or a straight
// line); the planner does that drawing, since it may need the network.
// ============================================================

import { cumulativeDistances, distance, projectOnLine, resample, simplifyIndices } from './geo';
import type { Coord, PlanLeg } from './model';
import { reversePlan } from './plan';

export interface Edit {
  legs: PlanLeg[];
  /** Legs whose line must be drawn again, from the point before to their `to`. */
  dirty: number[];
}

const at = (c: Coord | [number, number]): [number, number] => [c[0], c[1]];

/** A straight leg between two points, a point every 25 m (so heights can be read along it). */
export function straightLeg(from: [number, number], to: [number, number]): PlanLeg {
  return { to, mode: 'free', coordinates: resample([from, to], 25) };
}

/** Moves a point: the legs into and out of it are drawn again. */
export function movePoint(legs: readonly PlanLeg[], i: number, to: [number, number]): Edit {
  if (i < 0 || i >= legs.length) return { legs: [...legs], dirty: [] };
  const out = legs.map((l) => ({ ...l }));
  out[i] = { ...out[i]!, to, coordinates: i === 0 ? [to] : out[i]!.coordinates };
  const dirty = [i > 0 ? i : -1, i + 1 < out.length ? i + 1 : -1].filter((d) => d >= 1);
  return { legs: out, dirty };
}

/**
 * Inserts a point on a leg where it's tapped, splitting the leg's line
 * there: both halves keep their line and mode, so nothing is redrawn.
 */
export function insertPoint(legs: readonly PlanLeg[], legIndex: number, tap: [number, number]): Edit {
  const leg = legs[legIndex];
  if (!leg || legIndex === 0 || leg.coordinates.length < 2) return { legs: [...legs], dirty: [] };
  const cum = cumulativeDistances(leg.coordinates);
  const p = projectOnLine(tap[1], tap[0], leg.coordinates, cum);
  if (!p) return { legs: [...legs], dirty: [] };
  const point: [number, number] = [p.point[0], p.point[1]];
  const first: PlanLeg = { to: point, mode: leg.mode, coordinates: [...leg.coordinates.slice(0, p.index + 1), point] };
  const second: PlanLeg = { to: leg.to, mode: leg.mode, coordinates: [point, ...leg.coordinates.slice(p.index + 1)] };
  return { legs: [...legs.slice(0, legIndex), first, second, ...legs.slice(legIndex + 1)], dirty: [] };
}

/** Removes a point. The start's removal makes the next point the start; a middle point's joins its two legs, drawn again. */
export function removePoint(legs: readonly PlanLeg[], i: number): Edit {
  if (i < 0 || i >= legs.length) return { legs: [...legs], dirty: [] };
  if (legs.length === 1) return { legs: [], dirty: [] };
  if (i === 0) {
    const next = legs[1]!;
    return { legs: [{ to: next.to, mode: next.mode, coordinates: [next.to] }, ...legs.slice(2)], dirty: [] };
  }
  if (i === legs.length - 1) return { legs: legs.slice(0, -1), dirty: [] };
  const joined: PlanLeg = { ...legs[i + 1]!, coordinates: [] };
  return { legs: [...legs.slice(0, i), joined, ...legs.slice(i + 2)], dirty: [i] };
}

/** Changes how the leg into point `i` is drawn: along the trails, or straight. */
export function setLegMode(legs: readonly PlanLeg[], i: number, mode: PlanLeg['mode']): Edit {
  if (i < 1 || i >= legs.length || legs[i]!.mode === mode) return { legs: [...legs], dirty: [] };
  const out = [...legs];
  out[i] = { ...out[i]!, mode };
  return { legs: out, dirty: [i] };
}

/** Back to the start, by the planner's current mode. Nothing to do if it already ends there. */
export function closeLoop(legs: readonly PlanLeg[], mode: PlanLeg['mode']): Edit {
  if (legs.length < 2) return { legs: [...legs], dirty: [] };
  const start = legs[0]!.to;
  const end = legs[legs.length - 1]!.to;
  if (distance(start[1], start[0], end[1], end[0]) < 15) return { legs: [...legs], dirty: [] };
  return { legs: [...legs, { to: start, mode, coordinates: [] }], dirty: [legs.length] };
}

/** There and back the same way: the legs again, reversed, after the last point. */
export function outAndBack(legs: readonly PlanLeg[]): Edit {
  if (legs.length < 2) return { legs: [...legs], dirty: [] };
  const back = reversePlan(legs).slice(1);
  return { legs: [...legs, ...back], dirty: [] };
}

export function reverseLegs(legs: readonly PlanLeg[]): Edit {
  return { legs: legs.length ? reversePlan(legs) : [], dirty: [] };
}

/**
 * A line kept from a file, a trail or an activity, made into legs to edit:
 * a point at each real bend, but no closer than `spacingM`, and at most
 * 60. Each leg keeps its stretch of the line exactly; `modeOf` says whether
 * it's along the trails (drawn solid, and found again if moved) or not.
 */
export function legsFromLine(coords: readonly Coord[], modeOf: (stretch: readonly Coord[]) => PlanLeg['mode'] = () => 'free', spacingM = 300): PlanLeg[] {
  if (coords.length < 2) return coords.length ? [{ to: at(coords[0]!), mode: 'free', coordinates: [at(coords[0]!)] }] : [];
  const cum = cumulativeDistances(coords);
  const length = cum[cum.length - 1]!;
  const spacing = Math.max(spacingM, length / 60);
  const bends = simplifyIndices(coords, 25);
  const keep: number[] = [0];
  for (const i of bends) {
    if (i === 0 || i === coords.length - 1) continue;
    if (cum[i]! - cum[keep[keep.length - 1]!]! >= spacing && length - cum[i]! >= spacing / 2) keep.push(i);
  }
  keep.push(coords.length - 1);
  const legs: PlanLeg[] = [{ to: at(coords[0]!), mode: 'free', coordinates: [at(coords[0]!)] }];
  for (let k = 1; k < keep.length; k++) {
    const stretch = coords.slice(keep[k - 1]!, keep[k]! + 1);
    legs.push({ to: at(coords[keep[k]!]!), mode: modeOf(stretch), coordinates: stretch.map((c) => (c.length > 2 ? [c[0], c[1], c[2]!] : [c[0], c[1]])) as Coord[] });
  }
  legs[0]!.mode = legs[1]?.mode ?? 'free';
  return legs;
}
