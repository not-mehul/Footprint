// ============================================================
// Reading and writing tracks: GPX 1.0/1.1, KML (LineString and
// gx:Track) and GeoJSON in, GPX 1.1 and GeoJSON out. Imports become
// routes (and, when the file carries times, can become activities);
// pins in a file become waypoints with a category guessed from their
// symbol.
// ============================================================

import { isValidLatLon } from './geo';
import type { Coord, PlannedRoute, Session, TrackPoint, Waypoint, WaypointCategory } from './model';
import { descendants, escapeXml, kid, kidText, kids, parseXml, type XmlElement } from './xml';

export type ImportFormat = 'gpx' | 'kml' | 'geojson';

export interface ImportedLine {
  name: string;
  coordinates: Coord[];
  /** Epoch ms per coordinate, when the file has them. */
  times: (number | null)[];
}

export interface ImportedWaypoint {
  name: string;
  note: string;
  category: WaypointCategory;
  latitude: number;
  longitude: number;
  elevationMeters: number | null;
}

export interface ImportResult {
  format: ImportFormat;
  name: string;
  lines: ImportedLine[];
  waypoints: ImportedWaypoint[];
}

export class ImportError extends Error {}

/** Files bigger than this are refused before parsing. */
export const MAX_IMPORT_BYTES = 40 * 1024 * 1024;
/** Points past this are dropped (a week of 1 Hz recording). */
const MAX_POINTS = 600_000;

export function detectFormat(fileName: string, text: string): ImportFormat | null {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'gpx') return 'gpx';
  if (ext === 'kml') return 'kml';
  if (ext === 'geojson' || ext === 'json') return 'geojson';
  const head = text.slice(0, 2000).toLowerCase();
  if (head.includes('<gpx')) return 'gpx';
  if (head.includes('<kml')) return 'kml';
  if (/^\s*\{/.test(head) && head.includes('"type"')) return 'geojson';
  return null;
}

export function parseTrackFile(fileName: string, text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError('too-large');
  const format = detectFormat(fileName, text);
  if (!format) throw new ImportError('unknown-format');
  const fallback = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported route';
  const result = format === 'gpx' ? parseGpx(text, fallback) : format === 'kml' ? parseKml(text, fallback) : parseGeoJson(text, fallback);
  if (!result.lines.some((l) => l.coordinates.length >= 2) && result.waypoints.length === 0) throw new ImportError('empty');
  return result;
}

// ---------- categories ----------

const CATEGORY_WORDS: [WaypointCategory, RegExp][] = [
  ['water', /water|drink|spring|fountain|tap|refill/i],
  ['camp', /camp|shelter|hut|tent|bivouac|lodging|refuge/i],
  ['hazard', /danger|hazard|caution|warning|avalanche|cliff|skull/i],
  ['viewpoint', /view|scenic|summit|peak|vista|lookout|panorama|overlook/i],
  ['trailhead', /trail ?head|parking|car park|start|trailhead/i],
];

export function guessCategory(...words: string[]): WaypointCategory {
  const text = words.join(' ');
  for (const [category, re] of CATEGORY_WORDS) if (re.test(text)) return category;
  return 'general';
}

/** The Garmin symbol names most tools read. */
const GPX_SYMBOL: Record<WaypointCategory, string> = {
  water: 'Drinking Water',
  camp: 'Campground',
  hazard: 'Danger Area',
  viewpoint: 'Scenic Area',
  trailhead: 'Trail Head',
  general: 'Flag, Blue',
};

// ---------- GPX ----------

const num = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const time = (s: string): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

function gpxPoint(el: XmlElement): { coord: Coord; time: number | null } | null {
  const lat = num(el.attrs.lat);
  const lon = num(el.attrs.lon);
  if (!isValidLatLon(lat, lon)) return null;
  const ele = num(kidText(el, 'ele'));
  return { coord: ele === null ? [lon!, lat!] : [lon!, lat!, ele], time: time(kidText(el, 'time')) };
}

export function parseGpx(text: string, fallbackName: string): ImportResult {
  const doc = parseXml(text);
  const gpx = descendants(doc, 'gpx')[0];
  if (!gpx) throw new ImportError('unknown-format');
  const meta = kid(gpx, 'metadata');
  const lines: ImportedLine[] = [];
  let total = 0;
  const take = (name: string, pts: XmlElement[]) => {
    const coordinates: Coord[] = [];
    const times: (number | null)[] = [];
    for (const p of pts) {
      if (total >= MAX_POINTS) break;
      const r = gpxPoint(p);
      if (!r) continue;
      coordinates.push(r.coord);
      times.push(r.time);
      total++;
    }
    if (coordinates.length) lines.push({ name, coordinates, times });
  };
  for (const trk of kids(gpx, 'trk')) {
    const name = kidText(trk, 'name');
    for (const seg of kids(trk, 'trkseg')) take(name, kids(seg, 'trkpt'));
  }
  for (const rte of kids(gpx, 'rte')) take(kidText(rte, 'name'), kids(rte, 'rtept'));
  const waypoints: ImportedWaypoint[] = [];
  for (const w of kids(gpx, 'wpt')) {
    const r = gpxPoint(w);
    if (!r) continue;
    const name = kidText(w, 'name');
    const note = kidText(w, 'desc') || kidText(w, 'cmt');
    waypoints.push({
      name: name || 'Waypoint',
      note,
      category: guessCategory(kidText(w, 'type'), kidText(w, 'sym'), name),
      latitude: r.coord[1],
      longitude: r.coord[0],
      elevationMeters: r.coord[2] ?? null,
    });
  }
  const name = (meta && kidText(meta, 'name')) || kidText(gpx, 'name') || lines.find((l) => l.name)?.name || fallbackName;
  return { format: 'gpx', name, lines, waypoints };
}

// ---------- KML ----------

function kmlCoordinates(s: string): Coord[] {
  const out: Coord[] = [];
  for (const tuple of s.trim().split(/\s+/)) {
    const [lon, lat, ele] = tuple.split(',').map((v) => num(v));
    if (!isValidLatLon(lat, lon)) continue;
    out.push(ele === null || ele === undefined ? [lon!, lat!] : [lon!, lat!, ele]);
    if (out.length >= MAX_POINTS) break;
  }
  return out;
}

export function parseKml(text: string, fallbackName: string): ImportResult {
  const doc = parseXml(text);
  const kml = descendants(doc, 'kml')[0] ?? doc;
  const lines: ImportedLine[] = [];
  const waypoints: ImportedWaypoint[] = [];
  for (const pm of descendants(kml, 'placemark')) {
    const name = kidText(pm, 'name');
    const note = kidText(pm, 'description').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    for (const ls of descendants(pm, 'linestring')) {
      const coordinates = kmlCoordinates(kidText(ls, 'coordinates'));
      if (coordinates.length) lines.push({ name, coordinates, times: coordinates.map(() => null) });
    }
    // gx:Track: <when> and <gx:coord> pairs (space-separated).
    for (const tr of descendants(pm, 'track')) {
      const whens = kids(tr, 'when').map((w) => time(w.text.trim()));
      const coordinates: Coord[] = [];
      const times: (number | null)[] = [];
      kids(tr, 'coord').forEach((c, i) => {
        const [lon, lat, ele] = c.text.trim().split(/\s+/).map((v) => num(v));
        if (!isValidLatLon(lat, lon)) return;
        coordinates.push(ele === null || ele === undefined ? [lon!, lat!] : [lon!, lat!, ele]);
        times.push(whens[i] ?? null);
      });
      if (coordinates.length) lines.push({ name, coordinates, times });
    }
    const hasLine = descendants(pm, 'linestring').length > 0 || descendants(pm, 'track').length > 0;
    if (!hasLine) {
      for (const pt of descendants(pm, 'point')) {
        const c = kmlCoordinates(kidText(pt, 'coordinates'))[0];
        if (!c) continue;
        waypoints.push({
          name: name || 'Waypoint',
          note,
          category: guessCategory(kidText(pm, 'styleurl'), name, note),
          latitude: c[1],
          longitude: c[0],
          elevationMeters: c[2] ?? null,
        });
      }
    }
  }
  const docEl = descendants(kml, 'document')[0];
  const name = (docEl && kidText(docEl, 'name')) || lines.find((l) => l.name)?.name || fallbackName;
  return { format: 'kml', name, lines, waypoints };
}

// ---------- GeoJSON ----------

type Json = unknown;

function geoCoord(c: Json): Coord | null {
  if (!Array.isArray(c)) return null;
  const [lon, lat, ele] = c as unknown[];
  if (!isValidLatLon(lat, lon)) return null;
  return typeof ele === 'number' && Number.isFinite(ele) ? [lon as number, lat as number, ele] : [lon as number, lat as number];
}

export function parseGeoJson(text: string, fallbackName: string): ImportResult {
  let data: Json;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('unknown-format');
  }
  const lines: ImportedLine[] = [];
  const waypoints: ImportedWaypoint[] = [];
  let name = '';
  const record = (o: Record<string, unknown>) => o;
  const visit = (node: Json, props: Record<string, unknown>) => {
    if (!node || typeof node !== 'object') return;
    const o = record(node as Record<string, unknown>);
    const type = o.type;
    if (type === 'FeatureCollection' && Array.isArray(o.features)) {
      if (typeof (o as { name?: unknown }).name === 'string') name ||= (o as { name: string }).name;
      for (const f of o.features.slice(0, 50_000)) visit(f, {});
    } else if (type === 'Feature') {
      visit(o.geometry, (o.properties as Record<string, unknown>) ?? {});
    } else if (type === 'GeometryCollection' && Array.isArray(o.geometries)) {
      for (const g of o.geometries) visit(g, props);
    } else if (type === 'LineString' || type === 'MultiLineString') {
      const parts = (type === 'LineString' ? [o.coordinates] : (o.coordinates as Json[])) as Json[];
      const featureName = typeof props.name === 'string' ? props.name : '';
      const allTimes = props.coordTimes ?? (props.coordinateProperties as Record<string, unknown> | undefined)?.times;
      parts.forEach((part, pi) => {
        if (!Array.isArray(part)) return;
        const coordinates: Coord[] = [];
        const times: (number | null)[] = [];
        const partTimes = Array.isArray(allTimes) ? (type === 'LineString' ? allTimes : allTimes[pi]) : null;
        part.slice(0, MAX_POINTS).forEach((c, i) => {
          const coord = geoCoord(c);
          if (!coord) return;
          coordinates.push(coord);
          const t = Array.isArray(partTimes) ? partTimes[i] : null;
          times.push(typeof t === 'string' ? time(t) : typeof t === 'number' ? t : null);
        });
        if (coordinates.length) lines.push({ name: featureName, coordinates, times });
      });
    } else if (type === 'Point') {
      const c = geoCoord(o.coordinates);
      if (!c) return;
      const pname = typeof props.name === 'string' ? props.name : 'Waypoint';
      const note = typeof props.note === 'string' ? props.note : typeof props.description === 'string' ? props.description : '';
      const cat = typeof props.category === 'string' ? props.category : '';
      waypoints.push({
        name: pname,
        note,
        category: guessCategory(cat, typeof props.sym === 'string' ? props.sym : '', pname),
        latitude: c[1],
        longitude: c[0],
        elevationMeters: c[2] ?? null,
      });
    }
  };
  visit(data, {});
  return { format: 'geojson', name: name || lines.find((l) => l.name)?.name || fallbackName, lines, waypoints };
}

/** All the lines of an import joined end to end, as one route. */
export function joinLines(lines: readonly ImportedLine[]): Coord[] {
  return lines.flatMap((l) => l.coordinates);
}

/** Whether the import carries a time on most of its points: then it can be kept as an activity. */
export function hasTimes(result: ImportResult): boolean {
  const all = result.lines.flatMap((l) => l.times);
  return all.length >= 2 && all.filter((t) => t !== null).length >= all.length * 0.9;
}

// ---------- GPX out ----------

const iso = (t: number) => new Date(t).toISOString();
const fixed = (n: number, d: number) => Number(n.toFixed(d)).toString();

function gpxWaypoints(waypoints: readonly Waypoint[]): string {
  return waypoints
    .map((w) => {
      const ele = w.elevationMeters === null ? '' : `<ele>${fixed(w.elevationMeters, 1)}</ele>`;
      const desc = w.note ? `<desc>${escapeXml(w.note)}</desc>` : '';
      return `  <wpt lat="${fixed(w.latitude, 7)}" lon="${fixed(w.longitude, 7)}">${ele}<time>${iso(w.createdAt)}</time><name>${escapeXml(w.name)}</name>${desc}<sym>${GPX_SYMBOL[w.category]}</sym><type>${w.category}</type></wpt>\n`;
    })
    .join('');
}

const header = (name: string, t: number) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Footprint" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n  <metadata><name>${escapeXml(name)}</name><time>${iso(t)}</time></metadata>\n`;

/** An activity as GPX 1.1: one track, a segment per stretch between pauses, and its waypoints. */
export function sessionToGpx(session: Session, points: readonly TrackPoint[], waypoints: readonly Waypoint[]): string {
  const segments = new Map<number, TrackPoint[]>();
  for (const p of points) {
    const list = segments.get(p.segment);
    if (list) list.push(p);
    else segments.set(p.segment, [p]);
  }
  const segs = [...segments.values()]
    .map(
      (pts) =>
        `    <trkseg>\n${pts
          .map((p) => {
            const ele = p.altitudeMeters === null ? '' : `<ele>${fixed(p.altitudeMeters, 1)}</ele>`;
            return `      <trkpt lat="${fixed(p.latitude, 7)}" lon="${fixed(p.longitude, 7)}">${ele}<time>${iso(p.timestamp)}</time></trkpt>\n`;
          })
          .join('')}    </trkseg>\n`,
    )
    .join('');
  const type = session.type === 'run' ? 'running' : 'hiking';
  return `${header(session.name, session.startTime)}${gpxWaypoints(waypoints)}  <trk>\n    <name>${escapeXml(session.name)}</name>\n    <type>${type}</type>\n${segs}  </trk>\n</gpx>\n`;
}

/** A route as GPX 1.1: a track without times (what most apps import as a route to follow). */
export function routeToGpx(route: PlannedRoute, waypoints: readonly Waypoint[]): string {
  const pts = route.coordinates
    .map((c) => `      <trkpt lat="${fixed(c[1], 7)}" lon="${fixed(c[0], 7)}">${c[2] === undefined ? '' : `<ele>${fixed(c[2], 1)}</ele>`}</trkpt>\n`)
    .join('');
  return `${header(route.name, route.createdAt)}${gpxWaypoints(waypoints)}  <trk>\n    <name>${escapeXml(route.name)}</name>\n    <trkseg>\n${pts}    </trkseg>\n  </trk>\n</gpx>\n`;
}

// ---------- GeoJSON out ----------

const waypointFeature = (w: Waypoint) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: w.elevationMeters === null ? [w.longitude, w.latitude] : [w.longitude, w.latitude, w.elevationMeters] },
  properties: { name: w.name, note: w.note, category: w.category, time: iso(w.createdAt) },
});

export function sessionToGeoJson(session: Session, points: readonly TrackPoint[], waypoints: readonly Waypoint[]): string {
  const segments = new Map<number, TrackPoint[]>();
  for (const p of points) segments.set(p.segment, [...(segments.get(p.segment) ?? []), p]);
  const parts = [...segments.values()];
  const coords = parts.map((pts) => pts.map((p) => (p.altitudeMeters === null ? [p.longitude, p.latitude] : [p.longitude, p.latitude, Number(p.altitudeMeters.toFixed(1))])));
  const times = parts.map((pts) => pts.map((p) => iso(p.timestamp)));
  return JSON.stringify({
    type: 'FeatureCollection',
    name: session.name,
    features: [
      {
        type: 'Feature',
        geometry: { type: 'MultiLineString', coordinates: coords },
        properties: {
          name: session.name,
          activity: session.type,
          start: iso(session.startTime),
          end: session.endTime === null ? null : iso(session.endTime),
          distanceMeters: Math.round(session.totalDistanceMeters),
          movingTimeSeconds: Math.round(session.movingTimeMs / 1000),
          elevationGainMeters: Math.round(session.elevationGainMeters),
          elevationLossMeters: Math.round(session.elevationLossMeters),
          coordTimes: times,
        },
      },
      ...waypoints.map(waypointFeature),
    ],
  });
}

export function routeToGeoJson(route: PlannedRoute, waypoints: readonly Waypoint[]): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    name: route.name,
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: route.coordinates },
        properties: {
          name: route.name,
          source: route.source,
          distanceMeters: Math.round(route.distanceMeters),
          elevationGainMeters: Math.round(route.elevationGainMeters),
        },
      },
      ...waypoints.map(waypointFeature),
    ],
  });
}

/** A file name from a title: "Morning run 2026-05-03.gpx". */
export function fileName(title: string, date: number, ext: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what is being removed
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Footprint';
  const d = new Date(date);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${safe} ${day}.${ext}`;
}
