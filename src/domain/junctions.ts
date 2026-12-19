// ============================================================
// Turn calls at the junctions a route passes, from the trail network in
// the map's own tiles (domain/router.ts builds it). A walker goes wrong
// at a fork, not at a bend in a path with nowhere else to go, so:
//
//   - where the route changes way at a junction, its turn is called;
//   - where it carries on but another way splits off close to straight
//     ahead, "Keep left" or "Keep right" is called;
//   - where it goes straight on and the other ways leave to the side,
//     nothing is said;
//   - a bend on a trail with no junction is shown but not said;
//   - off the network (open hill, a freehand leg) the line's own bends
//     are called, as they are with no map at all.
// ============================================================

import { bearing, cumulativeDistances, distance, pointAlong, projectOnLine, reverseLine, simplifyIndices, turnAngle } from './geo';
import type { Coord } from './model';
import { findTurns, turnDirection, type GuideCues, type Turn } from './navigation';
import { snapToGraph, type Graph } from './router';

/** A junction this close to the line is one the route goes through. */
const NODE_NEAR_M = 10;
/** The line this close to a way is on the network (a recorded track wanders off the path by this much). */
const ON_NETWORK_M = 25;
/** How far along each way its direction is judged. */
const BRANCH_M = 25;
/** How far before and after a junction the route's own direction is judged: far enough that GPS wander barely moves it. */
const ROUTE_LOOK_M = 40;
/** A change of way at least this sharp is a turn to call. */
const TURN_DEG = 35;
/** Another way this close to straight ahead makes a fork. */
const FORK_DEG = 50;
/** The route's way out must match one of the junction's ways this well. */
const MATCH_DEG = 35;
const SAMPLE_M = 5;
/** The route's direction is judged on the line with GPS wander smaller than this taken out. */
const SMOOTH_M = 12;
const GRID = 0.0005; // ~50 m

export function junctionCues(coords: readonly Coord[], g: Graph): GuideCues {
  const junctions = junctionGrid(g);
  return { forward: oneWay(coords, g, junctions), reverse: oneWay(reverseLine(coords), g, junctions) };
}

type JunctionGrid = Map<string, number[]>;
const gridKey = (lon: number, lat: number) => `${Math.floor(lon / GRID)},${Math.floor(lat / GRID)}`;

function junctionGrid(g: Graph): JunctionGrid {
  const grid: JunctionGrid = new Map();
  for (let n = 0; n < g.adj.length; n++) {
    if (g.adj[n]!.length < 3) continue;
    const k = gridKey(g.lon[n]!, g.lat[n]!);
    const list = grid.get(k);
    if (list) list.push(n);
    else grid.set(k, [n]);
  }
  return grid;
}

function junctionsNear(grid: JunctionGrid, g: Graph, lon: number, lat: number, maxM: number): { node: number; d: number }[] {
  const cx = Math.floor(lon / GRID);
  const cy = Math.floor(lat / GRID);
  const out: { node: number; d: number }[] = [];
  for (let x = cx - 1; x <= cx + 1; x++)
    for (let y = cy - 1; y <= cy + 1; y++)
      for (const n of grid.get(`${x},${y}`) ?? []) {
        const d = distance(lat, lon, g.lat[n]!, g.lon[n]!);
        if (d <= maxM) out.push({ node: n, d });
      }
  return out;
}

/** The bearing of a way leaving a junction, judged ~25 m along it (or at the next junction). */
function branchBearing(g: Graph, from: number, next: number): number {
  let prev = from;
  let cur = next;
  let travelled = distance(g.lat[from]!, g.lon[from]!, g.lat[next]!, g.lon[next]!);
  while (travelled < BRANCH_M && g.adj[cur]!.length === 2) {
    const onward = g.adj[cur]!.find((e) => e.to !== prev);
    if (!onward) break;
    travelled += onward.length;
    prev = cur;
    cur = onward.to;
  }
  return bearing(g.lat[from]!, g.lon[from]!, g.lat[cur]!, g.lon[cur]!);
}

function oneWay(coords: readonly Coord[], g: Graph, grid: JunctionGrid): Turn[] {
  if (coords.length < 2) return [];
  const cum = cumulativeDistances(coords);
  const length = cum[cum.length - 1]!;

  // Each pass through a junction, at the point of the route nearest it.
  const passes: { node: number; along: number; d: number }[] = [];
  const lastPass = new Map<number, (typeof passes)[number]>();
  for (let m = 0; m <= length; m += SAMPLE_M) {
    const p = pointAlong(coords, cum, m)!.point;
    for (const { node, d } of junctionsNear(grid, g, p[0], p[1], NODE_NEAR_M)) {
      const prev = lastPass.get(node);
      if (prev && m - prev.along <= 4 * NODE_NEAR_M) {
        if (d < prev.d) {
          prev.d = d;
          prev.along = m;
        }
        continue;
      }
      const pass = { node, along: m, d };
      passes.push(pass);
      lastPass.set(node, pass);
    }
  }

  // A copy with the wander taken out, to judge the route's own direction on.
  const kept = simplifyIndices(coords, SMOOTH_M);
  const smooth = kept.map((i) => coords[i]!);
  const smoothCum = cumulativeDistances(smooth);
  const vertexAt = (m: number) => {
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid]! <= m) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const smoothAlong = (m: number, lat: number, lon: number) => {
    const v = vertexAt(m);
    let k = 0;
    while (k < kept.length - 2 && kept[k + 1]! <= v) k++;
    return projectOnLine(lat, lon, smooth, smoothCum, Math.max(0, k - 1), Math.min(smooth.length - 1, k + 2))?.along ?? 0;
  };

  const calls: Turn[] = [];
  for (const { node, along } of passes) {
    // A route that starts or ends at a junction has no way in, or out, to judge.
    if (along < BRANCH_M / 2 || along > length - BRANCH_M / 2) continue;
    const jLat = g.lat[node]!;
    const jLon = g.lon[node]!;
    const s = smoothAlong(along, jLat, jLon);
    const before = pointAlong(smooth, smoothCum, s - ROUTE_LOOK_M)!.point;
    const after = pointAlong(smooth, smoothCum, s + ROUTE_LOOK_M)!.point;
    const bIn = bearing(before[1], before[0], jLat, jLon);
    const bOut = bearing(jLat, jLon, after[1], after[0]);
    const ways = g.adj[node]!.map((e) => branchBearing(g, node, e.to));
    const back = (bIn + 180) % 360;
    const inWay = argmin(ways, (b) => Math.abs(turnAngle(back, b)));
    const outWay = argmin(ways, (b, i) => (i === inWay ? Infinity : Math.abs(turnAngle(bOut, b))));
    if (outWay < 0 || Math.abs(turnAngle(bOut, ways[outWay]!)) > MATCH_DEG) continue;
    if (Math.abs(turnAngle(back, ways[inWay]!)) > MATCH_DEG) continue;
    // The route picks the ways in and out; the angles come from the ways
    // themselves, which don't wander as a recorded track does.
    const heading = (ways[inWay]! + 180) % 360;
    const others = ways.filter((_, i) => i !== inWay && i !== outWay).map((b) => turnAngle(heading, b));
    if (!others.length) continue;
    const angle = turnAngle(heading, ways[outWay]!);
    const point: [number, number] = [jLon, jLat];
    if (Math.abs(angle) >= TURN_DEG) {
      calls.push({ along, angle, direction: turnDirection(angle), point, announce: true });
      continue;
    }
    const close = others.filter((r) => Math.abs(r) < FORK_DEG);
    if (!close.length) continue;
    if (close.every((r) => angle < r)) calls.push({ along, angle, direction: 'keep-left', point, announce: true });
    else if (close.every((r) => angle > r)) calls.push({ along, angle, direction: 'keep-right', point, announce: true });
  }

  // The line's own bends: said off the network, only shown on it.
  const onNetwork = (m: number) => {
    for (const dm of [-20, 0, 20]) {
      const p = pointAlong(coords, cum, m + dm)!.point;
      if (!snapToGraph(g, p[0], p[1], ON_NETWORK_M)) return false;
    }
    return true;
  };
  for (const bend of findTurns(coords)) {
    if (calls.some((c) => c.announce && Math.abs(c.along - bend.along) <= 30)) continue;
    calls.push({ ...bend, announce: !onNetwork(bend.along) });
  }

  calls.sort((a, b) => a.along - b.along);
  // One call per place: two junctions a few metres apart are one decision.
  const out: Turn[] = [];
  for (const c of calls) {
    const prev = out[out.length - 1];
    if (prev && c.along - prev.along < 15) {
      if (c.announce && (!prev.announce || Math.abs(c.angle) > Math.abs(prev.angle))) out[out.length - 1] = c;
    } else out.push(c);
  }
  return out;
}

function argmin<T>(xs: readonly T[], f: (x: T, i: number) => number): number {
  let best = -1;
  let bestV = Infinity;
  xs.forEach((x, i) => {
    const v = f(x, i);
    if (v < bestV) {
      bestV = v;
      best = i;
    }
  });
  return best;
}
