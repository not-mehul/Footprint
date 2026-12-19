// ============================================================
// Waymarked Trails (waymarkedtrails.org) maps the waymarked hiking routes
// in OpenStreetMap. Its API lists the routes in an area and gives each
// one's ways, in order, in web-mercator metres. This reads those answers;
// src/online/waymarked.ts asks the questions.
// ============================================================

import type { Coord } from './model';

/** How a route is known: international, national, regional or local. */
export type TrailGroup = 'INT' | 'NAT' | 'REG' | 'LOC';

export const GROUP_WORDS: Record<string, string> = {
  INT: 'International route',
  NAT: 'National route',
  REG: 'Regional route',
  LOC: 'Local route',
};

export interface TrailSummary {
  id: number;
  name: string;
  group: string;
  /** "Fort William – Aviemore", from the route's itinerary, if it has one. */
  itinerary: string;
}

export interface TrailDetail extends TrailSummary {
  /** The line, [lon, lat], joined from the route's ways in order. */
  coordinates: Coord[];
  /** Metres, as Waymarked Trails measures it. */
  length: number;
  /** The route's own description, operator and website, where mapped. */
  note: string;
  operator: string;
  url: string;
}

interface WmtWay {
  geometry?: { type: string; coordinates: number[][] };
}
interface WmtNode {
  route_type?: string;
  ways?: WmtWay[];
  main?: WmtNode[];
  forward?: WmtNode | WmtNode[];
  length?: number;
}

const R = 6378137;
/** Web-mercator metres to [lon, lat], to six places (about 10 cm). */
export function fromMercator(x: number, y: number): [number, number] {
  const lon = (x / R) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI);
  return [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
}

/** Web-mercator metres of a [west, south, east, north] box in degrees, for the API's bbox. */
export function toMercatorBox(b: readonly [number, number, number, number]): [number, number, number, number] {
  const x = (lon: number) => (lon * Math.PI * R) / 180;
  const y = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));
  return [x(b[0]), y(b[1]), x(b[2]), y(b[3])];
}

export function parseTrailList(json: unknown): TrailSummary[] {
  const results = (json as { results?: unknown[] })?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((r) => {
    const t = r as { type?: string; id?: number; name?: string; group?: string; itinerary?: string[]; ref?: string };
    if (t.type !== 'relation' || typeof t.id !== 'number') return [];
    return [{ id: t.id, name: t.name?.trim() || t.ref || 'Unnamed route', group: t.group ?? 'LOC', itinerary: Array.isArray(t.itinerary) ? t.itinerary.join(' – ') : '' }];
  });
}

/** Gaps smaller than this between one way and the next are joined; larger ones are joined too, but straight. */
const JOIN_M = 30;

/** The route's ways as one line: each way turned round if it fits that way, the forward branch of any split. */
export function parseTrailDetail(json: unknown): TrailDetail | null {
  const d = json as { id?: number; name?: string; group?: string; itinerary?: string[]; tags?: Record<string, string>; route?: WmtNode; note?: string; url?: string };
  if (typeof d?.id !== 'number' || !d.route) return null;
  const pieces: number[][][] = [];
  const visit = (n: WmtNode) => {
    for (const w of n.ways ?? []) if (w.geometry?.type === 'LineString' && w.geometry.coordinates.length >= 2) pieces.push(w.geometry.coordinates);
    for (const c of n.main ?? []) visit(c);
    if (n.forward) for (const c of Array.isArray(n.forward) ? n.forward : [n.forward]) visit(c);
  };
  visit(d.route);
  if (!pieces.length) return null;
  const line: number[][] = [];
  const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
  for (const raw of pieces) {
    let piece = raw;
    const end = line[line.length - 1];
    if (end) {
      // Turned round if its far end is the nearer one.
      if (dist(end, piece[piece.length - 1]!) < dist(end, piece[0]!)) piece = [...piece].reverse();
      if (dist(end, piece[0]!) < JOIN_M) piece = piece.slice(1);
    } else if (pieces.length > 1) {
      // The first way: turned to meet the second.
      const next = pieces[1]!;
      const near = (p: number[]) => Math.min(dist(p, next[0]!), dist(p, next[next.length - 1]!));
      if (near(piece[0]!) < near(piece[piece.length - 1]!)) piece = [...piece].reverse();
    }
    line.push(...piece);
  }
  const tags = d.tags ?? {};
  return {
    id: d.id,
    name: d.name?.trim() || tags.name || tags.ref || 'Unnamed route',
    group: d.group ?? 'LOC',
    itinerary: Array.isArray(d.itinerary) ? d.itinerary.join(' – ') : '',
    coordinates: line.map(([x, y]) => fromMercator(x!, y!)),
    length: d.route.length ?? 0,
    note: d.note ?? tags.description ?? '',
    operator: tags.operator ?? '',
    url: d.url ?? tags.website ?? '',
  };
}
