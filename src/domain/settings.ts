// ============================================================
// The person's choices, with their defaults. Kept in the database's
// settings row (src/db); the theme is mirrored to localStorage so the
// first paint has it (index.html).
// ============================================================

import type { ActivityType } from './model';
import type { Units } from './units';

export type ThemeSetting = 'system' | 'dark' | 'light';
export type AutoBackup = 'daily' | 'weekly' | 'monthly' | 'off';
/** What an alert sounds like: a tone, the words spoken, or both. */
export type AlertVoice = 'tone' | 'words' | 'both';
/** What the map is drawn on: the topo map's own colours, or satellite imagery under its lines. */
export type BaseMap = 'topo' | 'satellite';

export interface Settings {
  theme: ThemeSetting;
  haptics: boolean;
  units: Units;
  /** What Quick Start records: the last profile chosen. */
  lastActivityType: ActivityType;
  /** Adaptive GPS, stopping the GPS when still, the map drawn less often. */
  batterySaver: boolean;
  /** Keep the screen on while the live screen is open. */
  keepScreenOn: boolean;
  offRouteAlerts: boolean;
  offRouteThresholdM: number;
  turnAlerts: boolean;
  /** A sound with each alert, besides the vibration. */
  alertSound: boolean;
  /** What that sound is. */
  alertVoice: AlertVoice;
  /** Say each km (or mile) as it passes: the split time, and the pace on a run. */
  splitAnnouncements: boolean;
  contours: boolean;
  hillshade: boolean;
  terrain3d: boolean;
  baseMap: BaseMap;
  /** Car parks, water, toilets, shelters and viewpoints from the map's own data. */
  mapPois: boolean;
  /** The routes you've saved, faintly, on the Map tab. */
  mapRoutes: boolean;
  /** Everywhere you've recorded, as a heatmap on the Map tab. */
  mapHeat: boolean;
  /** Keep the tiles the map loads, for offline use later. */
  autoCache: boolean;
  /** Place search online (Photon) and trails near here (Waymarked Trails): off until asked for. */
  onlineDiscovery: boolean;
  /** The forecast on a route (Open-Meteo): off until asked for. */
  weather: boolean;
  /** Ask brouter.de for snap-to-trail routes when the phone is online. */
  onlineRouting: boolean;
  /** Send every finished activity to Health Connect. */
  healthConnectAuto: boolean;
  autoBackup: AutoBackup;
  backupFolder: { uri: string; name: string } | null;
  lastBackupAt: string | null;
  deviceId: string;
  /** The map's last view, to open where it was left. */
  lastView: { center: [number, number]; zoom: number } | null;
  /** Activities list filter, remembered (style.md §14). */
  activityFilter: 'all' | ActivityType;
  /** Routes list filter: 'all', 'want', 'favourite' or a list's id. */
  routeFilter: string;
  /** The trip planned before setting out, with its time to be back by; stays on the phone. */
  trip: TripPlan | null;
  /** Shown the location explainer once. */
  onboarded: boolean;
}

/** A trip told to someone before setting out. */
export interface TripPlan {
  routeId: string | null;
  name: string;
  /** Epoch ms. */
  startAt: number;
  backBy: number;
  /** A reminder on the phone at backBy. */
  reminder: boolean;
}

export function defaultSettings(deviceId: string): Settings {
  return {
    theme: 'system',
    haptics: true,
    units: guessUnits(),
    lastActivityType: 'run',
    batterySaver: false,
    keepScreenOn: false,
    offRouteAlerts: true,
    offRouteThresholdM: 40,
    turnAlerts: true,
    alertSound: true,
    alertVoice: 'both',
    splitAnnouncements: false,
    contours: true,
    hillshade: true,
    terrain3d: false,
    baseMap: 'topo',
    mapPois: true,
    mapRoutes: true,
    mapHeat: false,
    autoCache: true,
    onlineRouting: false,
    onlineDiscovery: false,
    weather: false,
    healthConnectAuto: false,
    autoBackup: 'off',
    backupFolder: null,
    lastBackupAt: null,
    deviceId,
    lastView: null,
    activityFilter: 'all',
    routeFilter: 'all',
    trip: null,
    onboarded: false,
  };
}

/** Miles in the US, Liberia and Myanmar (and the UK's roads, but its runners use kilometres). */
function guessUnits(): Units {
  const lang = globalThis.navigator?.language ?? 'en-GB';
  return /-(US|LR|MM)\b/i.test(lang) ? 'imperial' : 'metric';
}

/** Fills in anything a stored row from an older version lacks. */
export function withDefaults(stored: Partial<Settings> | undefined, deviceId: string): Settings {
  return { ...defaultSettings(stored?.deviceId ?? deviceId), ...(stored ?? {}) };
}

export const OFF_ROUTE_MIN_M = 20;
export const OFF_ROUTE_MAX_M = 150;

/** Whether an automatic backup is due (Daily · Weekly · Monthly · Off). */
export function isBackupDue(mode: AutoBackup, last: string | null, now = Date.now()): boolean {
  if (mode === 'off') return false;
  if (!last) return true;
  const days = { daily: 1, weekly: 7, monthly: 30 }[mode];
  return now - Date.parse(last) >= days * 86_400_000 - 3_600_000;
}
