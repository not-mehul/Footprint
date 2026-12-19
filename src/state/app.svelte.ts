// ============================================================
// The app's settled state: the person's settings and the lists every
// screen shows (activities, routes, pins, map areas), loaded once and
// refreshed after each change.
// ============================================================

import { counts, listLists, listPacks, listRegions, listRoutes, listSessions, loadSettings, saveSettings, standaloneWaypoints } from '../db/store';
import type { MapPack, MapRegion, PlannedRoute, RouteList, Session, Waypoint } from '../domain/model';
import { defaultSettings, type Settings } from '../domain/settings';
import { setEnabledPacks } from '../map/packs';
import { setCachePolicy } from '../map/tilecache';

class AppState {
  status = $state<'loading' | 'ready' | 'failed'>('loading');
  settings = $state<Settings>(defaultSettings(''));
  sessions = $state.raw<Session[]>([]);
  routes = $state.raw<PlannedRoute[]>([]);
  pins = $state.raw<Waypoint[]>([]);
  regions = $state.raw<MapRegion[]>([]);
  packs = $state.raw<MapPack[]>([]);
  lists = $state.raw<RouteList[]>([]);
  /** Bumps whenever stored data changes, for screens that read it themselves. */
  revision = $state(0);

  async init(): Promise<void> {
    try {
      this.settings = await loadSettings();
      await this.refresh();
      this.status = 'ready';
    } catch (err) {
      console.error('Storage unavailable', err);
      this.status = 'failed';
    }
  }

  async refresh(): Promise<void> {
    const [sessions, routes, pins, regions, packs, lists] = await Promise.all([listSessions(), listRoutes(), standaloneWaypoints(), listRegions(), listPacks(), listLists()]);
    this.lists = lists;
    this.sessions = sessions;
    this.routes = routes;
    this.pins = pins;
    this.regions = regions;
    this.packs = packs;
    setEnabledPacks(packs);
    this.revision++;
  }

  /** Changes settings and keeps them. */
  async set(patch: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    setCachePolicy({ autoCache: this.settings.autoCache });
    await saveSettings(this.settings);
  }

  counts = counts;
}

export const app = new AppState();
