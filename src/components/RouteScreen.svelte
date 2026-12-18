<script lang="ts">
  // A route: its line and pins, how far and how much climb, its profile,
  // and Follow, which starts recording with the route guide on. The More
  // menu holds editing, the offline map along it, export and delete.
  import { getRoute, routeWaypoints } from '../db/store';
  import { boundsOf, cumulativeDistances } from '../domain/geo';
  import { newId, type ActivityType, type PlannedRoute, type Waypoint } from '../domain/model';
  import { findTurns } from '../domain/navigation';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatBytes } from '../domain/units';
  import { ESTIMATED_TILE_BYTES } from '../domain/tiles';
  import { line } from '../map/geojson';
  import { exportRoute, quickStart, removeRoute, renameRoute, type ExportFormat } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { corridorPaths, downloads, newRegion } from '../state/downloads.svelte';
  import { putRegion } from '../db/store';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';

  let { id }: { id: string } = $props();

  let route = $state.raw<PlannedRoute | null>(null);
  let waypoints = $state.raw<Waypoint[]>([]);
  let missing = $state(false);
  let menuOpen = $state(false);
  let renaming = $state(false);
  let name = $state('');

  $effect(() => {
    void app.revision;
    void ui.waypointDraft;
    void Promise.all([getRoute(id), routeWaypoints(id)]).then(([r, w]) => {
      if (!r) missing = true;
      route = r ?? null;
      waypoints = w;
    });
  });
  $effect(() => {
    if (missing) ui.close();
  });

  const units = $derived(app.settings.units);
  const fit = $derived(route ? boundsOf(route.coordinates) : null);
  const pins = $derived(waypoints.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })));
  const profile = $derived.by(() => {
    if (!route) return [];
    const cum = cumulativeDistances(route.coordinates);
    const out: [number, number][] = [];
    route.coordinates.forEach((c, i) => {
      if (c[2] !== undefined && Number.isFinite(c[2])) out.push([cum[i]!, c[2]]);
    });
    return out;
  });
  const turns = $derived(route ? findTurns(route.coordinates).length : 0);
  const region = $derived(app.regions.find((r) => r.routeId === id) ?? null);
  const job = $derived(region ? downloads.job(region.id) : null);
  const following = $derived(recorder.active && recorder.route?.id === id);

  let type = $state<ActivityType>(app.settings.lastActivityType);

  async function follow() {
    if (recorder.active) {
      await recorder.follow(id);
      ui.open({ kind: 'live' });
      return;
    }
    await quickStart(type, id);
  }

  async function downloadCorridor() {
    menuOpen = false;
    if (!route) return;
    if (region) {
      void downloads.run(region);
      return;
    }
    const paths = corridorPaths(route.coordinates);
    const ok = await ui.confirm({
      title: 'Download the map along it?',
      message: `About ${formatBytes(paths.length * ESTIMATED_TILE_BYTES)} for 1.5 km either side of the line, so the map, contours and pins work with no signal.`,
      action: 'Download',
    });
    if (!ok) return;
    const r = newRegion({ id: newId(), name: route.name, bounds: boundsOf(route.coordinates)!, routeId: id, coords: route.coordinates });
    await putRegion(r);
    await app.refresh();
    void downloads.run(r);
  }

  async function run(fn: () => Promise<unknown>) {
    menuOpen = false;
    await fn();
  }
  const exportAs = (format: ExportFormat, how: 'share' | 'save') => run(() => exportRoute(id, format, how));

  async function remove() {
    menuOpen = false;
    ui.close();
    await removeRoute(id);
  }

  function openPin(pinId: string) {
    const w = waypoints.find((x) => x.id === pinId);
    if (w) ui.waypointDraft = { id: w.id, sessionId: null, routeId: id, latitude: w.latitude, longitude: w.longitude, elevationMeters: w.elevationMeters };
  }
</script>

<header class="screen-header">
  <button type="button" class="btn-icon screen-header-back" aria-label="Back" onclick={() => ui.close()}><Icon name="chevronLeft" size={22} /></button>
  <h1 class="screen-header-title">{route?.name ?? ''}</h1>
  <div class="screen-header-actions">
    <button type="button" class="btn-icon" id="routeMore" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  </div>
</header>

{#if route}
  <main class="summary">
    <div class="summary-map">
      <MapView label="Map of {route.name}" overlays={{ route: line(route.coordinates) }} {pins} {fit} still onpinclick={openPin} />
    </div>

    <div class="hairline-grid summary-stats is-three">
      <div class="stat-tile">
        <span class="t-stat hero-figure">{distanceValue(route.distanceMeters, units)}</span>
        <span class="t-field-label">Distance, {distanceUnit(units)}</span>
      </div>
      <div class="stat-tile">
        <span class="t-stat">+{elevationValue(route.elevationGainMeters, units)}</span>
        <span class="t-field-label">Climb, {elevationUnit(units)}</span>
      </div>
      <div class="stat-tile">
        <span class="t-stat">{turns}</span>
        <span class="t-field-label">{turns === 1 ? 'Turn' : 'Turns'} alerted</span>
      </div>
    </div>

    {#if profile.length > 1}
      <h2 class="t-section-label">Elevation</h2>
      <div class="panel chart-panel"><ElevationChart {profile} {units} label="Elevation along the route" /></div>
    {/if}

    {#if region}
      <p class="notice route-offline" role="status">
        <Icon name={job ? 'download' : region.remaining > 0 ? 'cloudOff' : 'check'} size={20} />
        <span class="notice-text">
          <span class="notice-title">
            {#if job}Downloading the map along it… {Math.round((job.done / Math.max(1, job.total)) * 100)}%{:else if region.remaining > 0}Map along it partly downloaded{:else}Map along it is on the phone{/if}
          </span>
          <span class="notice-detail">{formatBytes(region.bytes)}</span>
        </span>
      </p>
    {/if}

    <div class="follow-bar">
      {#if !recorder.active}
        <div class="segmented follow-type" role="radiogroup" aria-label="Activity">
          <button type="button" role="radio" aria-checked={type === 'run'} onclick={() => (type = 'run')}>Run</button>
          <button type="button" role="radio" aria-checked={type === 'hike'} onclick={() => (type = 'hike')}>Hike</button>
        </div>
      {/if}
      <button type="button" class="btn btn-primary" id="followRoute" disabled={following} onclick={follow}>
        <Icon name="navigation" size={18} />{following ? 'Following' : recorder.active ? 'Follow this instead' : 'Follow'}
      </button>
    </div>
    <p class="t-hint">
      {app.settings.offRouteAlerts ? `Off-route alert past ${app.settings.offRouteThresholdM} m` : 'Off-route alerts are off'}{app.settings.turnAlerts ? ', and a heads-up before each bend.' : '.'}
    </p>
  </main>
{/if}

{#if menuOpen && route}
  <Modal title={route.name} closeLabel="Close" onclose={() => (menuOpen = false)}>
    <h3 class="t-section-label">Send</h3>
    <div class="menu-tiles">
      <button type="button" class="menu-tile" onclick={() => void exportAs('gpx', 'share')}><Icon name="share" size={20} />Share GPX</button>
      <button type="button" class="menu-tile" onclick={() => void exportAs('gpx', 'save')}><Icon name="download" size={20} />Save GPX</button>
      <button type="button" class="menu-tile" onclick={() => void exportAs('geojson', 'save')}><Icon name="file" size={20} />GeoJSON</button>
    </div>
    <ul class="menu-list">
      <li>
        <button type="button" class="menu-row" id="downloadCorridor" onclick={downloadCorridor}>
          <Icon name="cloudOff" size={20} /><span class="menu-row-text">Map for offline</span>
          <span class="menu-row-value">{region ? (region.remaining > 0 ? 'Resume' : 'Kept') : ''}</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" onclick={() => { menuOpen = false; ui.open({ kind: 'planner', routeId: id }); }}>
          <Icon name="penLine" size={20} /><span class="menu-row-text">Edit on the map</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" onclick={() => { menuOpen = false; name = route?.name ?? ''; renaming = true; }}>
          <Icon name="pencil" size={20} /><span class="menu-row-text">Rename</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row is-danger" id="deleteRoute" onclick={remove}>
          <Icon name="trash" size={20} /><span class="menu-row-text">Delete</span>
        </button>
      </li>
    </ul>
  </Modal>
{/if}

{#if renaming}
  <Modal title="Rename route" closeLabel="Close" onclose={() => (renaming = false)}>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" type="text" maxlength="120" bind:value={name} />
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (renaming = false)}>Cancel</button>
      <button type="button" class="btn btn-primary" disabled={!name.trim()} onclick={() => void renameRoute(id, name).then(() => (renaming = false))}>Save</button>
    </div>
  </Modal>
{/if}
