// ============================================================
// The `Footprint` Capacitor plugin (android/…/FootprintPlugin.kt): what
// the page cannot do from a WebView. Recording keeps running in a
// foreground service with the screen off and the page asleep, keeping
// its points in its own store until the page drains them; off-route and
// turn alerts are raised there too. Footprint runs only in the Android
// app; development and test builds swap in a stand-in (standin.ts) so the
// page can be driven in a desktop browser, and release builds leave it out.
// ============================================================

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ActivityType } from '../domain/model';
import type { TurnDirection } from '../domain/navigation';
import type { AlertVoice } from '../domain/settings';

/** A turn call as the service takes it: [metres along, angle, direction, said out loud]. */
export type ServiceCue = [number, number, TurnDirection, boolean];

/** A point as the service keeps it: [timestamp, lat, lon, altitude, accuracy, speed, segment]. */
export type NativePoint = [number, number, number, number | null, number, number | null, number];

export interface RouteForService {
  /** [lon, lat] pairs. */
  coordinates: [number, number][];
  thresholdM: number;
  offRoute: boolean;
  turns: boolean;
  sound: boolean;
  /** With sound on: a tone, the words, or both. */
  voice: AlertVoice;
  name: string;
  /** Turn calls for each way along the route; null leaves the service to find the bends itself. */
  cues: { forward: ServiceCue[]; reverse: ServiceCue[] } | null;
}

export interface TrackingOptions {
  sessionId: string;
  type: ActivityType;
  /** "Morning run", for the notification. */
  title: string;
  batterySaver: boolean;
  /** "km" or "mi", for the notification's distance. */
  unit: 'km' | 'mi';
  route: RouteForService | null;
  /** Say each km or mile as it passes. */
  splits: boolean;
}

export interface TrackingStatus {
  active: boolean;
  sessionId: string | null;
  paused: boolean;
  segment: number;
  barometer: boolean;
}

export type HealthStatus = 'available' | 'needs-update' | 'unavailable';

export interface FootprintPlugin {
  // Location permission: while in use, then (optionally) notifications for the service's card.
  checkLocation(): Promise<{ location: PermissionState | 'prompt-with-rationale'; precise: boolean; notifications: PermissionState | 'prompt-with-rationale' }>;
  requestLocation(): Promise<{ location: PermissionState | 'prompt-with-rationale'; precise: boolean; notifications: PermissionState | 'prompt-with-rationale' }>;
  openAppSettings(): Promise<void>;

  startTracking(options: TrackingOptions): Promise<TrackingStatus>;
  pauseTracking(): Promise<TrackingStatus>;
  resumeTracking(): Promise<TrackingStatus>;
  stopTracking(): Promise<TrackingStatus>;
  trackingStatus(): Promise<TrackingStatus>;
  updateTracking(options: { batterySaver?: boolean; route?: RouteForService | null; unit?: 'km' | 'mi'; splits?: boolean }): Promise<void>;
  /** Points kept since `after` (a timestamp), oldest first, at most `limit`. */
  drainPoints(options: { sessionId: string; after: number; limit?: number }): Promise<{ points: NativePoint[]; more: boolean }>;
  /** The page has stored everything up to `upTo`: the service may let it go. */
  ackPoints(options: { sessionId: string; upTo: number }): Promise<void>;

  keepScreenOn(options: { on: boolean }): Promise<void>;
  hasBarometer(): Promise<{ value: boolean }>;

  /** Saves text where the person chooses (Storage Access Framework). */
  saveDocument(options: { name: string; mime: string; text: string }): Promise<{ saved: boolean }>;

  /** Picks a .pmtiles or .mbtiles file and keeps a copy the app owns. */
  importMapPack(): Promise<{ id?: string; name?: string; format?: 'pmtiles' | 'mbtiles'; bytes?: number; meta?: Record<string, string> }>;
  mapPackRead(options: { id: string; offset: number; length: number }): Promise<{ data: string }>;
  mapPackTile(options: { id: string; z: number; x: number; y: number }): Promise<{ data: string | null }>;
  deleteMapPack(options: { id: string }): Promise<void>;

  healthStatus(): Promise<{ status: HealthStatus; granted: boolean }>;
  healthRequest(): Promise<{ granted: boolean }>;
  healthWrite(options: HealthActivity): Promise<{ written: boolean }>;
  healthOpenSettings(): Promise<void>;

  /** The battery: 0–100, and whether it's charging. */
  batteryStatus(): Promise<{ level: number; charging: boolean }>;
  /** A reminder on the phone at a time (epoch ms), even with the app closed; replaces any earlier one. */
  scheduleReminder(options: { at: number; title: string; text: string }): Promise<{ scheduled: boolean }>;
  cancelReminder(): Promise<void>;

  addListener(event: 'tripReminder', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'points', fn: (e: { sessionId: string; points: NativePoint[] }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'trackingState', fn: (e: TrackingStatus & { reason?: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'openFile', fn: (e: { name: string; text: string }) => void): Promise<PluginListenerHandle>;
}

/** What Health Connect is sent for one activity. */
export interface HealthActivity {
  id: string;
  title: string;
  type: ActivityType;
  startTime: number;
  endTime: number;
  distanceMeters: number;
  elevationGainMeters: number;
  /** [timestamp, lat, lon, altitude|null] */
  route: [number, number, number, number | null][];
}

export const Footprint = registerPlugin<FootprintPlugin>(
  'Footprint',
  // Replaced at build time: a release build ("production") has no stand-in at all.
  import.meta.env.MODE === 'production' ? {} : { web: () => import('./standin').then((m) => new m.FootprintStandIn()) },
);
