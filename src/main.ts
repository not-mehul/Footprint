// ============================================================
// Footprint: loads the settings and lists, carries on with an activity
// that was being recorded when the app closed, and mounts the UI.
// ============================================================

import { App as CapacitorApp } from '@capacitor/app';
import { dismissOverlay, setFeel, startFeel, startIconMotion } from 'dusk-dawn';
import { mount } from 'svelte';
import App from './App.svelte';
import { trimBrowsedTiles } from './map/tilecache';
import { selectTick, successTick, tick } from './platform/haptics';
import { listenForFiles, listenForLinks } from './platform/incoming';
import { Footprint } from './platform/native';
import { applyTheme } from './platform/theme';
import { finishActivity, readImport } from './state/actions';
import { app } from './state/app.svelte';
import { backup } from './state/backup.svelte';
import { recorder } from './state/recorder.svelte';
import { resumeTrip } from './state/trip';
import { ui } from './state/ui.svelte';
import './styles/app.css';

function onLink(action: string, params: Record<string, string>): void {
  if (action === 'route' && params.id && app.routes.some((r) => r.id === params.id)) {
    ui.go('routes');
    ui.open({ kind: 'route', id: params.id });
  } else if (recorder.active) {
    ui.open({ kind: 'live' });
  }
}

async function start(): Promise<void> {
  await app.init();
  applyTheme(app.settings.theme);
  document.documentElement.lang = 'en';

  // Haptics (style.md §11.4), all off with the switch in Settings; icons move when pressed (§11.5).
  setFeel({ driver: { select: selectTick, tick, success: successTick }, enabled: () => app.settings.haptics });
  startFeel(document);
  startIconMotion(document);

  mount(App, { target: document.getElementById('app')! });

  if (app.status !== 'ready') return;

  recorder.stoppedElsewhere = () => void finishActivity();
  // An activity under way when the app was closed: carry on with it.
  const resumed = await recorder.restore().catch((err: unknown) => {
    console.error('Could not restore the activity', err);
    return false;
  });
  if (resumed) ui.open({ kind: 'live' });

  // Off-route and turn alerts, and the splits, are said by the tracking service.

  // A trip told to someone: say it once it's past its time; the phone's reminder opens here.
  resumeTrip();
  void Footprint.addListener('tripReminder', () => (ui.tripDue = true));

  void backup.ifDue();
  void trimBrowsedTiles().catch(() => undefined);

  void CapacitorApp.addListener('backButton', () => {
    if (dismissOverlay()) return;
    if (!ui.back()) void CapacitorApp.exitApp();
  });
  void CapacitorApp.addListener('resume', () => {
    void recorder.catchUp();
    resumeTrip();
    void backup.ifDue();
  });
  // Whatever the service kept while the page slept.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void recorder.catchUp();
    else void recorder.flush();
  });
  void listenForLinks(onLink);
  void listenForFiles((file) => void readImport(file));
}

void start();
