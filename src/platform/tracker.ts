// ============================================================
// Where points come from while recording: the tracking service
// (src/platform/native.ts), which keeps recording with the screen off
// and is drained whenever the page wakes.
// ============================================================

import type { PluginListenerHandle } from '@capacitor/core';
import type { TrackPoint } from '../domain/model';
import { Footprint, type NativePoint, type RouteForService, type TrackingOptions, type TrackingStatus } from './native';

export interface PointSource {
  start(options: TrackingOptions): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  update(options: { batterySaver?: boolean; route?: RouteForService | null; unit?: 'km' | 'mi'; splits?: boolean }): Promise<void>;
  /** Points recorded after `after` that the page hasn't seen (a cold start, a sleep). */
  catchUp(sessionId: string, after: number): Promise<TrackPoint[]>;
  /** Stored up to here: the source may forget them. */
  stored(sessionId: string, upTo: number): Promise<void>;
  status(): Promise<TrackingStatus | null>;
  onPoints(fn: (points: TrackPoint[]) => void): () => void;
  /** Paused, resumed or stopped from outside the page (the notification's buttons). */
  onState(fn: (status: TrackingStatus) => void): () => void;
}

export const unpackNative = (sessionId: string, p: NativePoint): TrackPoint => ({
  sessionId,
  timestamp: p[0],
  latitude: p[1],
  longitude: p[2],
  altitudeMeters: p[3],
  accuracyMeters: p[4],
  speedMps: p[5],
  segment: p[6],
});

class NativeSource implements PointSource {
  private listeners = new Set<(points: TrackPoint[]) => void>();
  private stateListeners = new Set<(s: TrackingStatus) => void>();
  private handles: Promise<PluginListenerHandle>[] = [];

  constructor() {
    this.handles.push(
      Footprint.addListener('points', (e) => {
        const points = e.points.map((p) => unpackNative(e.sessionId, p));
        for (const fn of this.listeners) fn(points);
      }),
      Footprint.addListener('trackingState', (s) => {
        for (const fn of this.stateListeners) fn(s);
      }),
    );
  }
  async start(options: TrackingOptions) {
    await Footprint.startTracking(options);
  }
  async pause() {
    await Footprint.pauseTracking();
  }
  async resume() {
    await Footprint.resumeTracking();
  }
  async stop() {
    await Footprint.stopTracking();
  }
  async update(options: Parameters<PointSource['update']>[0]) {
    await Footprint.updateTracking(options);
  }
  async catchUp(sessionId: string, after: number) {
    const out: TrackPoint[] = [];
    let from = after;
    for (let page = 0; page < 200; page++) {
      const { points, more } = await Footprint.drainPoints({ sessionId, after: from, limit: 2000 });
      out.push(...points.map((p) => unpackNative(sessionId, p)));
      if (!more || !points.length) break;
      from = points[points.length - 1]![0];
    }
    return out;
  }
  async stored(sessionId: string, upTo: number) {
    await Footprint.ackPoints({ sessionId, upTo });
  }
  async status() {
    return Footprint.trackingStatus().catch(() => null);
  }
  onPoints(fn: (points: TrackPoint[]) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  onState(fn: (s: TrackingStatus) => void) {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }
}

let source: PointSource | null = null;
export function pointSource(): PointSource {
  source ??= new NativeSource();
  return source;
}

/** Location permission, asked the plain way: once, when it's first needed. */
export async function ensureLocation(): Promise<'granted' | 'denied' | 'prompt'> {
  const now = await Footprint.checkLocation();
  if (now.location === 'granted') return 'granted';
  const asked = await Footprint.requestLocation();
  return asked.location === 'granted' ? 'granted' : 'denied';
}

/** Whether location is already allowed, without asking. */
export async function locationState(): Promise<'granted' | 'denied' | 'prompt'> {
  const now = await Footprint.checkLocation().catch(() => null);
  return now?.location === 'granted' ? 'granted' : now?.location === 'denied' ? 'denied' : 'prompt';
}

/** One position, for "centre on me" on the map: the WebView's own, which Android answers once location is allowed. */
export function currentPosition(): Promise<GeolocationPosition | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }));
}
