// ============================================================
// Everywhere you've been, for the Map tab's heatmap: every recorded
// activity's line, a point every 25 m, read from the database once and
// kept until the activities change.
// ============================================================

import { sessionPoints } from '../db/store';
import { distance } from '../domain/geo';
import type { Session } from '../domain/model';
import type { FC } from './geojson';

const STEP_M = 25;
let held: { key: string; data: FC } | null = null;

export async function heatPoints(sessions: readonly Session[]): Promise<FC> {
  const done = sessions.filter((s) => s.status === 'done');
  const key = done.map((s) => `${s.id}:${s.updatedAt}`).join('|');
  if (held?.key === key) return held.data;
  const coords: number[][] = [];
  for (const s of done) {
    const pts = await sessionPoints(s.id);
    let last: { latitude: number; longitude: number } | null = null;
    for (const p of pts) {
      if (last && distance(last.latitude, last.longitude, p.latitude, p.longitude) < STEP_M) continue;
      coords.push([p.longitude, p.latitude]);
      last = p;
    }
  }
  const data: FC = { type: 'FeatureCollection', features: coords.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: coords } }] : [] };
  held = { key, data };
  return data;
}
