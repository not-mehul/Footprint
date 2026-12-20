// ============================================================
// A stand-in for the Android plugin, for development and the end-to-end
// tests only: a release build never contains it (see native.ts). It plays
// the tracking service with the desktop browser's location (Playwright
// sets it in the tests), keeping points until the page acknowledges them,
// and answers the rest as a phone without those features would: no
// barometer, no Health Connect, no battery reading, no map files.
// ============================================================

import { WebPlugin } from '@capacitor/core';
import type { FootprintPlugin, NativePoint, TrackingOptions, TrackingStatus } from './native';

type Permission = Awaited<ReturnType<FootprintPlugin['checkLocation']>>;

/** Kept across a reload, as the service outlives the page on the phone. */
const KEY = 'footprint.standin';
interface Held {
  sessionId: string;
  paused: boolean;
  segment: number;
}

export class FootprintStandIn extends WebPlugin implements Omit<FootprintPlugin, 'addListener'> {
  private watch: number | null = null;
  private held: Held | null = null;
  private kept: NativePoint[] = [];
  private last = 0;
  private reminder: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    try {
      this.held = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Held | null;
    } catch {
      this.held = null;
    }
    if (this.held) this.listen();
  }

  private save() {
    if (this.held) sessionStorage.setItem(KEY, JSON.stringify(this.held));
    else sessionStorage.removeItem(KEY);
  }

  private status(): TrackingStatus {
    return { active: !!this.held, sessionId: this.held?.sessionId ?? null, paused: this.held?.paused ?? false, segment: this.held?.segment ?? 0, barometer: false };
  }

  private listen() {
    if (this.watch !== null) return;
    this.watch = navigator.geolocation.watchPosition(
      (pos) => {
        const h = this.held;
        if (!h || h.paused) return;
        const t = Math.max(pos.timestamp, this.last + 1);
        this.last = t;
        const c = pos.coords;
        const point: NativePoint = [t, c.latitude, c.longitude, c.altitude ?? null, c.accuracy || 5, c.speed ?? null, h.segment];
        this.kept.push(point);
        this.notifyListeners('points', { sessionId: h.sessionId, points: [point] });
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0 },
    );
  }

  private async permission(): Promise<Permission> {
    const state = await navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state).catch(() => 'prompt' as const);
    return { location: state, precise: true, notifications: 'granted' };
  }

  checkLocation() {
    return this.permission();
  }
  async requestLocation(): Promise<Permission> {
    const now = await this.permission();
    if (now.location !== 'prompt') return now;
    const location = await new Promise<PermissionState>((resolve) =>
      navigator.geolocation.getCurrentPosition(
        () => resolve('granted'),
        (e) => resolve(e.code === e.PERMISSION_DENIED ? 'denied' : 'granted'),
        { timeout: 15_000 },
      ),
    );
    return { ...now, location };
  }
  async openAppSettings() {}

  async startTracking(options: TrackingOptions) {
    this.held = { sessionId: options.sessionId, paused: false, segment: 0 };
    this.kept = [];
    this.save();
    this.listen();
    return this.status();
  }
  async pauseTracking() {
    if (this.held) this.held.paused = true;
    this.save();
    return this.status();
  }
  async resumeTracking() {
    if (this.held) {
      this.held.paused = false;
      this.held.segment += 1;
    }
    this.save();
    return this.status();
  }
  async stopTracking() {
    if (this.watch !== null) navigator.geolocation.clearWatch(this.watch);
    this.watch = null;
    this.held = null;
    this.save();
    return this.status();
  }
  async trackingStatus() {
    return this.status();
  }
  async updateTracking() {}
  async drainPoints(options: { sessionId: string; after: number; limit?: number }) {
    const limit = options.limit ?? 2000;
    const after = this.held?.sessionId === options.sessionId ? this.kept.filter((p) => p[0] > options.after) : [];
    return { points: after.slice(0, limit), more: after.length > limit };
  }
  async ackPoints(options: { sessionId: string; upTo: number }) {
    if (this.held?.sessionId === options.sessionId) this.kept = this.kept.filter((p) => p[0] > options.upTo);
  }

  async keepScreenOn() {}
  async hasBarometer() {
    return { value: false };
  }

  /** A download stands in for the system's save dialog. */
  async saveDocument(options: { name: string; mime: string; text: string }) {
    const url = URL.createObjectURL(new Blob([options.text], { type: options.mime }));
    const a = Object.assign(document.createElement('a'), { href: url, download: options.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { saved: true };
  }

  /** Nothing picked: map files need the phone. */
  async importMapPack() {
    return {};
  }
  mapPackRead(): Promise<{ data: string }> {
    return Promise.reject(this.unavailable('Map files need the phone.'));
  }
  async mapPackTile() {
    return { data: null };
  }
  async deleteMapPack() {}

  async healthStatus() {
    return { status: 'unavailable' as const, granted: false };
  }
  async healthRequest() {
    return { granted: false };
  }
  async healthWrite() {
    return { written: false };
  }
  async healthOpenSettings() {}

  batteryStatus(): Promise<{ level: number; charging: boolean }> {
    return Promise.reject(this.unavailable('No battery reading here.'));
  }
  async scheduleReminder(options: { at: number; title: string; text: string }) {
    await this.cancelReminder();
    const wait = options.at - Date.now();
    if (wait > 0 && wait < 2 ** 31 - 1) this.reminder = setTimeout(() => this.notifyListeners('tripReminder', {}), wait);
    return { scheduled: true };
  }
  async cancelReminder() {
    if (this.reminder) clearTimeout(this.reminder);
    this.reminder = null;
  }
}
