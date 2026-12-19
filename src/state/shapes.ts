// Thumbnails for the activities list: each finished activity's line, cut
// down to a few dozen points and kept on the session the first time the
// list needs it, a handful at a time so a long history doesn't stall.

import { sessionPoints, setSessionShape } from '../db/store';
import { lineShape } from '../domain/geo';
import type { Session } from '../domain/model';
import { MAX_ACCURACY_M } from '../domain/stats';
import { app } from './app.svelte';

let running = false;

export async function fillShapes(sessions: readonly Session[]): Promise<void> {
  if (running) return;
  const missing = sessions.filter((s) => s.status === 'done' && !s.shape).slice(0, 12);
  if (!missing.length) return;
  running = true;
  try {
    for (const s of missing) {
      const points = await sessionPoints(s.id);
      const coords = points.filter((p) => p.accuracyMeters <= MAX_ACCURACY_M).map((p) => [p.longitude, p.latitude] as [number, number]);
      // An activity with no line still gets one, empty, so it isn't asked again.
      await setSessionShape(s.id, lineShape(coords));
    }
    await app.refresh();
  } finally {
    running = false;
  }
}
