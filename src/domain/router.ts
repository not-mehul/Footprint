// ============================================================
// Snap-to-trail without a server: a path network built from the map's
// own vector tiles (the paths, tracks and roads already on the phone),
// searched with A*. Tiles cut lines at their edges, so vertices are
// matched to about a metre and loose ends within a few metres are
// joined across the cut.
// ============================================================

import { distance, localProjection } from './geo';

export interface WayLine {
  coords: [number, number][];
  /** How much a metre of this way costs: 1 for a footpath, more for roads. */
  cost: number;
  /** What sort of way it is, for a route's mix of ground. */
  kind?: WayKind;
  /** Paved or not, where the map says. */
  paved?: boolean;
}

export type WayKind = 'path' | 'track' | 'quiet-road' | 'road';

/** OpenMapTiles `transportation` classes, grouped as a walker sees them. */
export function wayKind(cls: unknown): WayKind {
  switch (cls) {
    case 'path':
      return 'path';
    case 'track':
      return 'track';
    case 'minor':
    case 'service':
    case 'pedestrian':
    case 'pier':
      return 'quiet-road';
    default:
      return 'road';
  }
}

/** OpenMapTiles `transportation` classes, by how much a walker or runner wants them. */
export function wayCost(cls: unknown, subclass?: unknown): number | null {
  switch (cls) {
    case 'path':
      return subclass === 'steps' ? 1.3 : 1;
    case 'track':
      return 1.05;
    case 'minor':
    case 'service':
    case 'pedestrian':
      return 1.3;
    case 'tertiary':
    case 'raceway':
      return 1.8;
    case 'secondary':
      return 2.5;
    case 'primary':
      return 4;
    case 'pier':
      return 1.3;
    case 'trunk':
    case 'motorway':
    case 'aerialway':
    case 'bus_guideway':
    case 'rail':
    case 'transit':
    case 'ferry':
    case 'busway':
      return null;
    default:
      return 1.5;
  }
}

interface Edge {
  to: number;
  weight: number;
  length: number;
}

export interface Graph {
  lon: number[];
  lat: number[];
  adj: Edge[][];
  /** Segment index: cell key → [node a, node b] pairs. */
  cells: Map<string, [number, number][]>;
}

const KEY_SCALE = 1e5; // ~1.1 m
const CELL = 0.002; // ~200 m
const cellKey = (lon: number, lat: number) => `${Math.floor(lon / CELL)},${Math.floor(lat / CELL)}`;

export function buildGraph(lines: readonly WayLine[]): Graph {
  const index = new Map<string, number>();
  const g: Graph = { lon: [], lat: [], adj: [], cells: new Map() };
  const node = (lon: number, lat: number) => {
    const key = `${Math.round(lon * KEY_SCALE)},${Math.round(lat * KEY_SCALE)}`;
    let id = index.get(key);
    if (id === undefined) {
      id = g.lon.length;
      index.set(key, id);
      g.lon.push(lon);
      g.lat.push(lat);
      g.adj.push([]);
    }
    return id;
  };
  const link = (a: number, b: number, cost: number) => {
    if (a === b || g.adj[a]!.some((e) => e.to === b)) return;
    const length = distance(g.lat[a]!, g.lon[a]!, g.lat[b]!, g.lon[b]!);
    g.adj[a]!.push({ to: b, weight: length * cost, length });
    g.adj[b]!.push({ to: a, weight: length * cost, length });
    // Index the segment in every cell its bounding box touches.
    const x0 = Math.floor(Math.min(g.lon[a]!, g.lon[b]!) / CELL);
    const x1 = Math.floor(Math.max(g.lon[a]!, g.lon[b]!) / CELL);
    const y0 = Math.floor(Math.min(g.lat[a]!, g.lat[b]!) / CELL);
    const y1 = Math.floor(Math.max(g.lat[a]!, g.lat[b]!) / CELL);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = `${x},${y}`;
        const list = g.cells.get(k);
        if (list) list.push([a, b]);
        else g.cells.set(k, [[a, b]]);
      }
  };
  const ends: number[] = [];
  for (const line of lines) {
    if (line.coords.length < 2) continue;
    let prev = node(line.coords[0]![0], line.coords[0]![1]);
    ends.push(prev);
    for (let i = 1; i < line.coords.length; i++) {
      const cur = node(line.coords[i]![0], line.coords[i]![1]);
      link(prev, cur, line.cost);
      prev = cur;
    }
    ends.push(prev);
  }
  // Join loose ends cut apart at tile edges: an end with one neighbour,
  // within 3 m of another node, gets a link to the nearest.
  for (const end of new Set(ends)) {
    if (g.adj[end]!.length !== 1) continue;
    let best = -1;
    let bestD = 3;
    for (const [a, b] of g.cells.get(cellKey(g.lon[end]!, g.lat[end]!)) ?? []) {
      for (const n of [a, b]) {
        if (n === end || g.adj[end]!.some((e) => e.to === n)) continue;
        const d = distance(g.lat[end]!, g.lon[end]!, g.lat[n]!, g.lon[n]!);
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
    }
    if (best >= 0) link(end, best, 1);
  }
  return g;
}

interface Snap {
  a: number;
  b: number;
  t: number;
  lon: number;
  lat: number;
  distance: number;
}

/** The nearest point of the network to a point, within `maxM`. */
export function snapToGraph(g: Graph, lon: number, lat: number, maxM = 150): Snap | null {
  const proj = localProjection(lat, lon);
  const reach = Math.ceil(maxM / 200) + 1;
  const cx = Math.floor(lon / CELL);
  const cy = Math.floor(lat / CELL);
  let best: Snap | null = null;
  const seen = new Set<string>();
  for (let x = cx - reach; x <= cx + reach; x++)
    for (let y = cy - reach; y <= cy + reach; y++) {
      for (const [a, b] of g.cells.get(`${x},${y}`) ?? []) {
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [ax, ay] = proj.toXY(g.lat[a]!, g.lon[a]!);
        const [bx, by] = proj.toXY(g.lat[b]!, g.lon[b]!);
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d <= maxM && (!best || d < best.distance)) {
          best = { a, b, t, lon: g.lon[a]! + t * (g.lon[b]! - g.lon[a]!), lat: g.lat[a]! + t * (g.lat[b]! - g.lat[a]!), distance: d };
        }
      }
    }
  return best;
}

/** A binary heap of [priority, node]. */
class Heap {
  private items: [number, number][] = [];
  get size() {
    return this.items.length;
  }
  push(p: number, n: number) {
    const a = this.items;
    a.push([p, n]);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent]![0] <= a[i]![0]) break;
      [a[parent], a[i]] = [a[i]!, a[parent]!];
      i = parent;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/**
 * The path along the network between two points, as [lon, lat], starting
 * and ending where the points snap onto it. Null when either point is
 * too far from any way, or the two are not connected.
 */
export function routeBetween(g: Graph, from: [number, number], to: [number, number], maxSnapM = 150): [number, number][] | null {
  const s = snapToGraph(g, from[0], from[1], maxSnapM);
  const e = snapToGraph(g, to[0], to[1], maxSnapM);
  if (!s || !e) return null;
  const n = g.lon.length;
  const START = n;
  const END = n + 1;
  const lonOf = (i: number) => (i === START ? s.lon : i === END ? e.lon : g.lon[i]!);
  const latOf = (i: number) => (i === START ? s.lat : i === END ? e.lat : g.lat[i]!);
  // Both snaps on the same segment: straight along it.
  const sameSeg = (s.a === e.a && s.b === e.b) || (s.a === e.b && s.b === e.a);
  if (sameSeg) return [[s.lon, s.lat], [e.lon, e.lat]];
  const extra = new Map<number, Edge[]>();
  const addExtra = (a: number, b: number, length: number, weight: number) => {
    extra.set(a, [...(extra.get(a) ?? []), { to: b, length, weight }]);
    extra.set(b, [...(extra.get(b) ?? []), { to: a, length, weight }]);
  };
  const costOf = (a: number, b: number) => {
    const edge = g.adj[a]!.find((x) => x.to === b);
    return edge && edge.length > 0 ? edge.weight / edge.length : 1;
  };
  for (const [snap, id] of [
    [s, START],
    [e, END],
  ] as const) {
    const cost = costOf(snap.a, snap.b);
    const da = distance(snap.lat, snap.lon, g.lat[snap.a]!, g.lon[snap.a]!);
    const db = distance(snap.lat, snap.lon, g.lat[snap.b]!, g.lon[snap.b]!);
    addExtra(id, snap.a, da, da * cost);
    addExtra(id, snap.b, db, db * cost);
  }
  const neighbours = (i: number): Edge[] => [...(i < n ? g.adj[i]! : []), ...(extra.get(i) ?? [])];
  const best = new Map<number, number>([[START, 0]]);
  const prev = new Map<number, number>();
  const heap = new Heap();
  const h = (i: number) => distance(latOf(i), lonOf(i), e.lat, e.lon);
  heap.push(h(START), START);
  const done = new Set<number>();
  let found = false;
  let steps = 0;
  while (heap.size) {
    const [, cur] = heap.pop()!;
    if (done.has(cur)) continue;
    done.add(cur);
    if (cur === END) {
      found = true;
      break;
    }
    if (++steps > 400_000) break;
    const base = best.get(cur)!;
    for (const edge of neighbours(cur)) {
      const next = base + edge.weight;
      if (next < (best.get(edge.to) ?? Infinity)) {
        best.set(edge.to, next);
        prev.set(edge.to, cur);
        heap.push(next + h(edge.to), edge.to);
      }
    }
  }
  if (!found) return null;
  const path: [number, number][] = [];
  for (let i: number | undefined = END; i !== undefined; i = prev.get(i)) path.push([lonOf(i), latOf(i)]);
  path.reverse();
  // A snap that lands on a vertex repeats it: drop the repeat.
  return path.filter((p, i) => i === 0 || distance(p[1], p[0], path[i - 1]![1], path[i - 1]![0]) > 0.5);
}

/** Clips a polyline to the square [0, size], splitting it where it leaves and comes back. */
export function clipLine(line: readonly [number, number][], size: number): [number, number][][] {
  const out: [number, number][][] = [];
  let current: [number, number][] = [];
  const inside = (p: [number, number]) => p[0] >= 0 && p[0] <= size && p[1] >= 0 && p[1] <= size;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    // Liang–Barsky: the part of a→b inside the square, as t0..t1.
    let t0 = 0;
    let t1 = 1;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    let visible = true;
    for (const [p, q] of [
      [-dx, a[0]],
      [dx, size - a[0]],
      [-dy, a[1]],
      [dy, size - a[1]],
    ] as const) {
      if (p === 0) {
        if (q < 0) visible = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!visible || t0 > t1) {
      if (current.length >= 2) out.push(current);
      current = [];
      continue;
    }
    const start: [number, number] = [a[0] + t0 * dx, a[1] + t0 * dy];
    const end: [number, number] = [a[0] + t1 * dx, a[1] + t1 * dy];
    if (!current.length) current.push(start);
    current.push(end);
    if (t1 < 1 || !inside(b)) {
      if (current.length >= 2) out.push(current);
      current = [];
    }
  }
  if (current.length >= 2) out.push(current);
  return out;
}
