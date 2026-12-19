// ============================================================
// Where points come from while recording. On Android: the tracking
// service (src/platform/native.ts), which keeps recording with the
// screen off and is drained whenever the page wakes. In the browser:
// the Geolocation API, for as long as the page is open.
// ============================================================

import type { PluginListenerHandle } from '@capacitor/core';
import type { TrackPoint } from '../domain/model';
import { Footprint, isNative, type NativePoint, type RouteForService, type TrackingOptions, type TrackingStatus } from './native';

export interface PointSource {
  readonly native: boolean;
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
  readonly native = true;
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

class WebSource implements PointSource {
  readonly native = false;
  private watch: number | null = null;
  private sessionId: string | null = null;
  private paused = false;
  private segment = 0;
  private last = 0;
  private listeners = new Set<(points: TrackPoint[]) => void>();

  async start(options: TrackingOptions) {
    this.sessionId = options.sessionId;
    this.segment = 0;
    this.paused = false;
    this.listen();
  }
  private listen() {
    if (this.watch !== null || !navigator.geolocation) return;
    this.watch = navigator.geolocation.watchPosition(
      (pos) => {
        if (this.paused || !this.sessionId) return;
        const t = Math.max(pos.timestamp, this.last + 1);
        this.last = t;
        const c = pos.coords;
        const point: TrackPoint = {
          sessionId: this.sessionId,
          timestamp: t,
          latitude: c.latitude,
          longitude: c.longitude,
          altitudeMeters: c.altitude ?? null,
          accuracyMeters: c.accuracy || 5,
          speedMps: c.speed ?? null,
          segment: this.segment,
        };
        for (const fn of this.listeners) fn([point]);
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0 },
    );
  }
  async pause() {
    this.paused = true;
  }
  async resume() {
    this.paused = false;
    this.segment += 1;
  }
  /** On reopening a page with a recording under way, carry on from its segment. */
  continueFrom(sessionId: string, segment: number, paused: boolean) {
    this.sessionId = sessionId;
    this.segment = segment;
    this.paused = paused;
    this.listen();
  }
  async stop() {
    if (this.watch !== null) navigator.geolocation.clearWatch(this.watch);
    this.watch = null;
    this.sessionId = null;
  }
  async update() {}
  async catchUp() {
    return [];
  }
  async stored() {}
  async status() {
    return null;
  }
  onPoints(fn: (points: TrackPoint[]) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  onState() {
    return () => undefined;
  }
}

let source: PointSource | null = null;
export function pointSource(): PointSource {
  source ??= isNative() ? new NativeSource() : new WebSource();
  return source;
}

export function continueWebRecording(sessionId: string, segment: number, paused: boolean): void {
  const s = pointSource();
  if (s instanceof WebSource) s.continueFrom(sessionId, segment, paused);
}

/** Location permission, asked the plain way: once, when it's first needed. */
export async function ensureLocation(): Promise<'granted' | 'denied' | 'prompt'> {
  if (isNative()) {
    const now = await Footprint.checkLocation();
    if (now.location === 'granted') return 'granted';
    const asked = await Footprint.requestLocation();
    return asked.location === 'granted' ? 'granted' : 'denied';
  }
  if (!navigator.geolocation) return 'denied';
  const state = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state).catch(() => 'prompt' as const);
  if (state === 'granted' || state === 'denied') return state;
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('granted'), (e) => resolve(e.code === e.PERMISSION_DENIED ? 'denied' : 'granted'), { timeout: 15_000 }));
}

/** Whether location is already allowed, without asking. */
export async function locationState(): Promise<'granted' | 'denied' | 'prompt'> {
  if (isNative()) {
    const now = await Footprint.checkLocation().catch(() => null);
    return now?.location === 'granted' ? 'granted' : now?.location === 'denied' ? 'denied' : 'prompt';
  }
  if (!navigator.geolocation) return 'denied';
  return (await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state).catch(() => null)) ?? 'prompt';
}

/** One position, for "centre on me" on the map. */
export function currentPosition(): Promise<GeolocationPosition | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }));
}
