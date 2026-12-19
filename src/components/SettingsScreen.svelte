<script lang="ts">
  // Settings (style.md §8.17): appearance, recording, following a route,
  // the map, Health Connect, your data, about.
  import { Stepper, Switch, reveal } from 'dusk-dawn';
  import { OFF_ROUTE_MAX_M, OFF_ROUTE_MIN_M, type AlertVoice, type BaseMap, type Settings, type ThemeSetting } from '../domain/settings';
  import type { Units } from '../domain/units';
  import { Footprint, isNative } from '../platform/native';
  import { app } from '../state/app.svelte';
  import { eggsFound, eggsTotal } from '../state/delight';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import BackupSection from './BackupSection.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';

  const settings = $derived(app.settings);
  const THEMES: { id: ThemeSetting; label: string }[] = [
    { id: 'system', label: 'System' },
    { id: 'dark', label: 'Dusk' },
    { id: 'light', label: 'Dawn' },
  ];
  const VOICES: { id: AlertVoice; label: string }[] = [
    { id: 'tone', label: 'Tone' },
    { id: 'words', label: 'Words' },
    { id: 'both', label: 'Both' },
  ];
  const BASES: { id: BaseMap; label: string }[] = [
    { id: 'topo', label: 'Topo' },
    { id: 'satellite', label: 'Satellite' },
  ];
  const UNITS: { id: Units; label: string }[] = [
    { id: 'metric', label: 'km, m' },
    { id: 'imperial', label: 'mi, ft' },
  ];

  /** Changes a setting; the ones the tracking service uses reach it at once. */
  async function set(patch: Partial<Settings>) {
    await app.set(patch);
    void recorder.settingsChanged();
  }

  let health = $state<{ status: string; granted: boolean } | null>(null);
  $effect(() => {
    if (isNative()) void Footprint.healthStatus().then((h) => (health = h)).catch(() => undefined);
  });

  async function healthAuto(on: boolean) {
    if (on && health?.status === 'available' && !health.granted) {
      const { granted } = await Footprint.healthRequest();
      health = { ...health, granted };
      if (!granted) {
        ui.notify('Footprint can’t write to Health Connect without its permission.', 'info');
        return;
      }
    }
    await app.set({ healthConnectAuto: on });
  }
</script>

<ScreenHeader title="Settings" onback={() => ui.close()} backId="settingsBack" />

<main class="settings stack" id="view-settings">
  <h2 class="t-section-label section-label">Appearance</h2>
  <div class="panel settings-group">
    <div class="settings-row">
      <span class="settings-row-text">
        <span class="settings-row-title">Theme</span>
        {#if settings.batterySaver}<span class="settings-row-hint">Dusk while Battery Saver is on</span>{/if}
      </span>
      <div class="segmented" role="radiogroup" aria-label="Theme">
        {#each THEMES as theme (theme.id)}
          <button type="button" role="radio" aria-checked={settings.theme === theme.id} onclick={(e) => void reveal(e.currentTarget, () => app.set({ theme: theme.id }))}>{theme.label}</button>
        {/each}
      </div>
    </div>
    <Switch id="switchHaptics" checked={settings.haptics} label="Haptics" hint="A tick on choices, a buzz for alerts on the trail." onchange={(v) => void app.set({ haptics: v })} />
  </div>

  <h2 class="t-section-label section-label">Recording</h2>
  <div class="panel settings-group">
    <div class="settings-row">
      <span class="settings-row-text"><span class="settings-row-title">Units</span></span>
      <div class="segmented" role="radiogroup" aria-label="Units">
        {#each UNITS as u (u.id)}
          <button type="button" role="radio" aria-checked={settings.units === u.id} onclick={() => void set({ units: u.id })}>{u.label}</button>
        {/each}
      </div>
    </div>
    <Switch
      id="switchBatterySaver"
      checked={settings.batterySaver}
      label="Battery Saver"
      hint="GPS every 5–10 s instead of every second, off while you stand still; the map plainer and in Dusk. Distance stays close; pace is coarser."
      onchange={(v) => void set({ batterySaver: v })}
    />
    <Switch id="switchScreenOn" checked={settings.keepScreenOn} label="Keep the screen on" hint="While the live screen is open. Recording carries on with it off either way." onchange={(v) => void app.set({ keepScreenOn: v })} />
    <Switch id="switchSplits" checked={settings.splitAnnouncements} label="Say each {settings.units === 'imperial' ? 'mile' : 'km'}" hint="The split time spoken as it passes, with the screen off too." onchange={(v) => void set({ splitAnnouncements: v })} />
  </div>

  <h2 class="t-section-label section-label">Following a route</h2>
  <div class="panel settings-group">
    <Switch id="switchOffRoute" checked={settings.offRouteAlerts} label="Off-route alerts" hint="A long double buzz when you stray, another when you’re back." onchange={(v) => void set({ offRouteAlerts: v })} />
    {#if settings.offRouteAlerts}
      <div class="settings-row">
        <span class="settings-row-text">
          <span class="settings-row-title">Off-route distance</span>
          <span class="settings-row-hint">Wider for loose trails and poor signal</span>
        </span>
        <Stepper id="offRouteThreshold" value={settings.offRouteThresholdM} label="Off-route distance" min={OFF_ROUTE_MIN_M} max={OFF_ROUTE_MAX_M} step={5} unit="m" onchange={(v) => void set({ offRouteThresholdM: v })} />
      </div>
    {/if}
    <Switch id="switchTurns" checked={settings.turnAlerts} label="Turn alerts" hint="About 30 m before each junction where the route turns or forks." onchange={(v) => void set({ turnAlerts: v })} />
    <Switch id="switchSound" checked={settings.alertSound} label="Alert sound" hint="For when the phone is in a pack." onchange={(v) => void set({ alertSound: v })} />
    {#if settings.alertSound}
      <div class="settings-row">
        <span class="settings-row-text"><span class="settings-row-title">Alerts say</span></span>
        <div class="segmented" role="radiogroup" aria-label="Alerts say">
          {#each VOICES as v (v.id)}
            <button type="button" role="radio" aria-checked={settings.alertVoice === v.id} onclick={() => void set({ alertVoice: v.id })}>{v.label}</button>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <h2 class="t-section-label section-label">Map</h2>
  <div class="panel settings-group">
    <div class="settings-row">
      <span class="settings-row-text"><span class="settings-row-title">Base map</span></span>
      <div class="segmented" role="radiogroup" aria-label="Base map">
        {#each BASES as b (b.id)}
          <button type="button" role="radio" aria-checked={settings.baseMap === b.id} onclick={() => void app.set({ baseMap: b.id })}>{b.label}</button>
        {/each}
      </div>
    </div>
    <Switch checked={settings.contours} label="Contour lines" hint="Drawn from terrain tiles, closer together as you zoom in." onchange={(v) => void app.set({ contours: v })} />
    <Switch checked={settings.hillshade} label="Hill shading" onchange={(v) => void app.set({ hillshade: v })} />
    <Switch checked={settings.terrain3d} label="3D terrain" hint="Tilt with two fingers. Uses more battery." onchange={(v) => void app.set({ terrain3d: v })} />
    <Switch checked={settings.mapPois} label="Places on the map" hint="Car parks, toilets, water, shelters, campsites and viewpoints." onchange={(v) => void app.set({ mapPois: v })} />
    <Switch
      id="switchDiscovery"
      checked={settings.onlineDiscovery}
      label="Online search and trails"
      hint="Place searches go to Photon as the words you type; trails near here come from Waymarked Trails, sent the map area on screen. Off, places are searched on the phone."
      onchange={(v) => void app.set({ onlineDiscovery: v })}
    />
    <Switch id="switchWeather" checked={settings.weather} label="Weather forecast" hint="On a route, from Open-Meteo, sent its start and highest point rounded to about a kilometre." onchange={(v) => void app.set({ weather: v })} />
    <Switch
      id="switchOnlineRouting"
      checked={settings.onlineRouting}
      label="Online trail-finding"
      hint="When planning with a signal, ask brouter.de for the path between two points, sending only those two points. Off, trails are found on the phone from the map."
      onchange={(v) => void app.set({ onlineRouting: v })}
    />
  </div>

  {#if isNative()}
    <h2 class="t-section-label section-label">Health Connect</h2>
    <div class="panel settings-group">
      {#if health && health.status !== 'available'}
        <p class="t-hint settings-note">{health.status === 'needs-update' ? 'Health Connect needs an update before Footprint can write to it.' : 'Health Connect isn’t on this phone.'}</p>
      {:else}
        <Switch id="switchHealth" checked={settings.healthConnectAuto} label="Send each activity" hint="The session, its route, distance and climb, when you finish. Or send one from its More menu." onchange={(v) => void healthAuto(v)} />
        <button type="button" class="settings-row" onclick={() => void Footprint.healthOpenSettings()}>
          <span class="settings-row-icon"><Icon name="heartPulse" size={20} /></span>
          <span class="settings-row-text"><span class="settings-row-title">Open Health Connect</span><span class="settings-row-hint">See or remove what Footprint wrote</span></span>
          <Icon name="chevronRight" class="settings-row-chevron" />
        </button>
      {/if}
    </div>
  {/if}

  <BackupSection />

  <h2 class="t-section-label section-label">About</h2>
  <div class="panel settings-group">
    <div class="settings-row">
      <span class="settings-row-text"><span class="settings-row-title">Version</span></span>
      <span class="settings-row-value">{__APP_VERSION__}</span>
    </div>
    <div class="settings-row">
      <span class="settings-row-text"><span class="settings-row-title">Easter eggs</span></span>
      <span class="settings-row-value" id="eggCount">{eggsFound()} of {eggsTotal} found</span>
    </div>
    <div class="settings-row">
      <span class="settings-row-text">
        <span class="settings-row-title">Credits</span>
        <span class="settings-row-hint">Map data © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap in the OpenMapTiles schema; terrain from Mapzen’s Terrain Tiles; online trail-finding by BRouter; maps drawn with MapLibre.</span>
      </span>
    </div>
  </div>
  <p class="t-hint about-foot"><em>Private.</em> No account and no tracking. Your routes stay on this phone; maps are fetched as you look, and only the two points you plan between go to BRouter, if you switch it on.</p>
</main>
