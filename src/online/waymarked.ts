// Trails near here, from Waymarked Trails' hiking map (waymarkedtrails.org).
// Sent: the map area on screen, or a route's number when one is opened.

import type { Bounds } from '../domain/geo';
import { parseTrailDetail, parseTrailList, toMercatorBox, type TrailDetail, type TrailSummary } from '../domain/waymarked';
import { getJson } from './net';

export const WAYMARKED = 'https://hiking.waymarkedtrails.org';
const API = `${WAYMARKED}/api/v1`;

export async function trailsIn(bounds: Bounds, signal?: AbortSignal): Promise<TrailSummary[]> {
  const box = toMercatorBox(bounds).map((v) => Math.round(v)).join(',');
  return parseTrailList(await getJson(`${API}/list/by_area?bbox=${box}&limit=40`, { signal }));
}

export async function trailsNamed(query: string, signal?: AbortSignal): Promise<TrailSummary[]> {
  return parseTrailList(await getJson(`${API}/list/search?query=${encodeURIComponent(query)}&limit=20`, { signal }));
}

export async function trailDetail(id: number, signal?: AbortSignal): Promise<TrailDetail | null> {
  return parseTrailDetail(await getJson(`${API}/details/relation/${id}`, { signal, keepMs: 3_600_000, timeoutMs: 30_000 }));
}

/** The route's own page on Waymarked Trails. */
export const trailPage = (id: number) => `${WAYMARKED}/#route?type=relation&id=${id}`;
