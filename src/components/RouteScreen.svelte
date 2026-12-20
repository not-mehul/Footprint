<script lang="ts">
  // A route: its line and pins, how far and how much climb, its profile,
  // and Follow, which starts recording with the route guide on. The More
  // menu holds editing, the offline map along it, export and delete.
  import { getRoute, routeWaypoints } from '../db/store';
  import { boundsOf, cumulativeDistances, pointAlong } from '../domain/geo';
  import { FAVOURITE_LIST, newId, WANT_LIST, type ActivityType, type PlannedRoute, type Waypoint } from '../domain/model';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatBytes, formatClock, formatDay, formatDuration, formatDurationWords } from '../domain/units';
  import { estimateMs, recentRunSpeed } from '../domain/stats';
  import { ESTIMATED_TILE_BYTES } from '../domain/tiles';
  import { empty, line, point } from '../map/geojson';
  import { exportRoute, quickStart, removeRoute, renameRoute, reverseRoute, type ExportFormat } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { corridorPaths, downloads, newRegion } from '../state/downloads.svelte';
  import { putRegion } from '../db/store';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import TrailFacts from './TrailFacts.svelte';
  import WeatherCard from './WeatherCard.svelte';
  import { highest } from '../domain/trail';
  import { followedRoute } from '../domain/record';
  import { linkToRoute, makeList, toggleList } from '../state/record';
  import { fillShapes } from '../state/shapes';
  import { playOn } from '../state/motion.svelte';
  import { routeToGpx, fileName } from '../domain/formats';
  import { defaultBackBy, hhmm, timeToday, tripMessage } from '../domain/trip';
  import { shareWithFiles } from '../platform/output';
  import { endTrip, startTrip } from '../state/trip';
  import type { Map as MlMap } from 'maplibre-gl';
  import MapView from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import ExportActions from './ui/ExportActions.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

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
  const cum = $derived(route ? cumulativeDistances(route.coordinates) : []);
  /** The spot a finger is on along the profile, shown on the map. */
  let scrubAt = $state<number | null>(null);
  const cursor = $derived.by(() => {
    if (!route || scrubAt === null) return empty();
    const p = pointAlong(route.coordinates, cum, scrubAt);
    return p ? point(p.point[0], p.point[1]) : empty();
  });
  const profile = $derived.by(() => {
    if (!route) return [];
    const out: [number, number][] = [];
    route.coordinates.forEach((c, i) => {
      if (c[2] !== undefined && Number.isFinite(c[2])) out.push([cum[i]!, c[2]]);
    });
    return out;
  });
  const startPlace = $derived(route?.coordinates[0] ? { lon: route.coordinates[0][0], lat: route.coordinates[0][1], elevation: route.coordinates[0][2] ?? null } : null);
  const topPlace = $derived.by(() => {
    const t = route && profile.length > 1 ? highest(profile) : null;
    const p = t && route ? pointAlong(route.coordinates, cum, t.at) : null;
    return p && t ? { lon: p.point[0], lat: p.point[1], elevation: t.height } : null;
  });
  const region = $derived(app.regions.find((r) => r.routeId === id) ?? null);
  const job = $derived(region ? downloads.job(region.id) : null);
  const following = $derived(recorder.active && recorder.route?.id === id);

  let type = $state<ActivityType>(app.settings.lastActivityType);
  const hasHeights = $derived(profile.length > 1);
  const runSpeed = $derived(recentRunSpeed(app.sessions));
  const estimate = $derived(route ? estimateMs(route.distanceMeters, hasHeights ? route.elevationGainMeters : 0, type, runSpeed) : 0);
  /** What following it will say. */
  const alertsLine = $derived.by(() => {
    const s = app.settings;
    if (!s.offRouteAlerts && !s.turnAlerts) return 'Alerts are off for following a route; turn them on in Settings.';
    const parts = [s.offRouteAlerts ? `an alert if you stray ${s.offRouteThresholdM} m` : null, s.turnAlerts ? 'a heads-up before each junction where it turns or forks' : null].filter(Boolean);
    return `Following it, either way round, you’ll get ${parts.join(', and ')}.`;
  });

  // Lists: the heart in the header, the rest under More.
  const inList = (l: string) => !!route?.lists?.includes(l);
  let listsOpen = $state(false);
  let newList = $state('');
  async function flip(list: string, words: string) {
    const now = await toggleList(id, list);
    if (now && list === FAVOURITE_LIST) playOn('favouriteRoute', 'heartbeat');
    ui.notify(now ? `Added to ${words}.` : `Taken out of ${words}.`, 'success');
  }

  // Your times on it: the activities that followed it, best and latest; and ones that went this way without following it.
  const times = $derived(app.sessions.filter((s) => s.routeId === id));
  const whole = $derived(route ? times.filter((s) => s.totalDistanceMeters >= route!.distanceMeters * 0.8) : []);
  const bestTime = $derived(whole.reduce<(typeof times)[number] | null>((b, s) => (!b || s.movingTimeMs < b.movingTimeMs ? s : b), null));
  // Activities' thumbnail lines are what's matched; any not made yet are made now.
  $effect(() => {
    void fillShapes(app.sessions);
  });
  const offers = $derived(route ? app.sessions.filter((s) => !s.routeId && s.shape && followedRoute(s.shape, s.totalDistanceMeters, route!.coordinates, route!.distanceMeters)).slice(0, 3) : []);

  // Telling someone before setting out: when, back by when, the route and a map; then a reminder.
  let mapRef: MlMap | null = null;
  let tripOpen = $state(false);
  let tripStart = $state('');
  let tripBack = $state('');
  let tripReminder = $state(true);
  const tripHere = $derived(app.settings.trip?.routeId === id ? app.settings.trip : null);
  function planTrip() {
    menuOpen = false;
    const now = Date.now();
    tripStart = hhmm(now);
    tripBack = hhmm(defaultBackBy(now, estimate));
    tripReminder = true;
    tripOpen = true;
  }
  const tripTimes = $derived.by(() => {
    const start = timeToday(tripStart);
    let back = timeToday(tripBack, start ?? Date.now());
    if (start !== null && back !== null && back <= start) back += 86_400_000;
    return start !== null && back !== null ? { start, back } : null;
  });
  /** The map as it is now, as a picture; null if it can't be had. */
  function mapPicture(): Promise<Blob | null> {
    const m = mapRef;
    if (!m) return Promise.resolve(null);
    return new Promise((resolve) => {
      const done = setTimeout(() => resolve(null), 2000);
      m.once('render', () => {
        try {
          m.getCanvas().toBlob((b) => { clearTimeout(done); resolve(b); }, 'image/png');
        } catch {
          clearTimeout(done);
          resolve(null);
        }
      });
      m.triggerRepaint();
    });
  }
  async function shareTrip() {
    if (!route || !tripTimes) return;
    const { start, back } = tripTimes;
    const climb = hasHeights && route.elevationGainMeters >= 1 ? `${elevationValue(route.elevationGainMeters, units)} ${elevationUnit(units)}` : null;
    const first = route.coordinates[0];
    const text = tripMessage({
      name: route.name,
      distance: `${distanceValue(route.distanceMeters, units)} ${distanceUnit(units)}`,
      climb,
      duration: formatDurationWords(estimate),
      start: formatClock(start),
      backBy: formatClock(back),
      startAt: first ? [first[1], first[0]] : null,
    });
    const files: { name: string; blob: Blob }[] = [{ name: fileName(route.name, route.createdAt, 'gpx'), blob: new Blob([routeToGpx(route, waypoints)], { type: 'application/gpx+xml' }) }];
    const picture = await mapPicture();
    if (picture) files.unshift({ name: 'map.png', blob: picture });
    const how = await shareWithFiles(`Trip: ${route.name}`, text, files);
    if (how === 'cancelled' || how === 'failed') {
      if (how === 'failed') ui.notify('Couldn’t share it from here.', 'error');
      return;
    }
    if (how === 'copied') ui.notify('The message is copied, ready to paste.', 'success');
    await startTrip({ routeId: id, name: route.name, startAt: start, backBy: back, reminder: tripReminder });
    tripOpen = false;
  }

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
    const satellite = app.settings.baseMap === 'satellite';
    const paths = corridorPaths(route.coordinates, satellite);
    const ok = await ui.confirm({
      title: 'Download the map along it?',
      message: `About ${formatBytes(paths.length * ESTIMATED_TILE_BYTES)} for 1.5 km either side of the line${satellite ? ', satellite imagery included,' : ''} so the map, contours and pins work with no signal.`,
      action: 'Download',
    });
    if (!ok) return;
    const r = newRegion({ id: newId(), name: route.name, bounds: boundsOf(route.coordinates)!, routeId: id, coords: route.coordinates, satellite });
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

<ScreenHeader title={route?.name ?? ''} onback={() => ui.close()}>
  {#snippet actions()}
    <button type="button" class="btn-icon list-toggle" id="favouriteRoute" aria-label="Favourite" title="Favourite" aria-pressed={inList(FAVOURITE_LIST)} onclick={() => void flip(FAVOURITE_LIST, 'Favourites')}><Icon name="heart" size={20} /></button>
    <button type="button" class="btn-icon" id="routeMore" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  {/snippet}
</ScreenHeader>

{#if route}
  <main class="summary">
    <div class="summary-side">
      <div class="summary-map">
        <MapView drawIn label="Map of {route.name}" overlays={{ route: line(route.coordinates), cursor }} {pins} {fit} still onpinclick={openPin} onready={(m) => (mapRef = m)} />
      </div>
    </div>

    <div class="summary-body stack">
      <StatGrid columns={2} label="Figures">
        <StatTile label="Distance" unit={distanceUnit(units)} value={distanceValue(route.distanceMeters, units)} />
        <StatTile label={type === 'run' ? 'Run time' : 'Hike time'} value={formatDurationWords(estimate)} />
        <StatTile label="Climb" unit={elevationUnit(units)} value={hasHeights ? `+${elevationValue(route.elevationGainMeters, units)}` : '–'} />
        <StatTile label="Descent" unit={elevationUnit(units)} value={hasHeights ? `−${elevationValue(route.elevationLossMeters, units)}` : '–'} />
      </StatGrid>
      <p class="t-hint">
        {type === 'run' ? (runSpeed ? 'At your recent running pace.' : 'At an easy pace, until you’ve a few runs recorded.') : 'By Naismith’s rule, with time added for the climb.'}
      </p>

      {#if profile.length > 1}
        <h2 class="t-section-label section-label">Elevation</h2>
        <div class="panel chart-panel"><ElevationChart {profile} {units} label="Elevation along the route" onscrub={(d) => (scrubAt = d)} /></div>
      {/if}

      {#if times.length || offers.length}
        <h2 class="t-section-label section-label">Your times</h2>
        {#if times.length}
          <ul class="panel menu-list route-times" id="routeTimes">
            {#each times.slice(0, 8) as s, i (s.id)}
              <li>
                <button type="button" class="menu-row" onclick={() => ui.open({ kind: 'activity', id: s.id })}>
                  <Icon name={s.type === 'run' ? 'activity' : 'mountain'} size={20} />
                  <span class="menu-row-text">{formatDay(s.startTime)} · {formatClock(s.startTime)}<span class="t-hint pin-note">{[s === bestTime && whole.length > 1 ? 'Your best' : null, i === 0 && times.length > 1 ? 'Latest' : null, `${distanceValue(s.totalDistanceMeters, units)} ${distanceUnit(units)}`].filter(Boolean).join(' · ')}</span></span>
                  <span class="menu-row-value tabular">{formatDuration(s.movingTimeMs)}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#each offers as s (s.id)}
          <div class="notice route-offer" data-id={s.id}>
            <Icon name="footprints" size={20} />
            <span class="notice-text">
              <span class="notice-title">{s.name}, {formatDay(s.startTime)}, went this way</span>
              <span class="notice-detail">Count it as a time on this route?</span>
            </span>
            <button type="button" class="btn btn-secondary" onclick={() => void linkToRoute(s.id, id)}>Count it</button>
          </div>
        {/each}
      {/if}

      <h2 class="t-section-label section-label">About it</h2>
      <TrailFacts coords={route.coordinates} {profile} distanceM={route.distanceMeters} climbM={route.elevationGainMeters} {units} />

      {#if startPlace}
        <h2 class="t-section-label section-label">Weather</h2>
        <WeatherCard start={startPlace} top={topPlace} />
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

      <p class="t-hint">{alertsLine}</p>

      <ActionBar id="followBar">
        {#if !recorder.active}
          <div class="segmented follow-type is-narrow" role="radiogroup" aria-label="Activity">
            <button type="button" role="radio" aria-checked={type === 'run'} onclick={() => (type = 'run')}>Run</button>
            <button type="button" role="radio" aria-checked={type === 'hike'} onclick={() => (type = 'hike')}>Hike</button>
          </div>
        {/if}
        <button type="button" class="btn btn-primary" id="followRoute" disabled={following} onclick={follow}>
          <Icon name="navigation" size={18} />{following ? 'Following' : recorder.active ? 'Follow this instead' : 'Follow'}
        </button>
      </ActionBar>
    </div>
  </main>
{/if}

{#if menuOpen && route}
  <Modal title={route.name} closeLabel="Close" onclose={() => (menuOpen = false)}>
    <ExportActions onexport={(f, how) => void exportAs(f, how)} />
    <ul class="menu-list">
      <li>
        <button type="button" class="menu-row" id="downloadCorridor" onclick={downloadCorridor}>
          <Icon name="cloudOff" size={20} /><span class="menu-row-text">Map for offline</span>
          <span class="menu-row-value">{region ? (region.remaining > 0 ? 'Resume' : 'Kept') : ''}</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="routeLists" onclick={() => { menuOpen = false; newList = ''; listsOpen = true; }}>
          <Icon name="folder" size={20} /><span class="menu-row-text">Lists</span>
          <span class="menu-row-value">{(route.lists ?? []).length || ''}</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        {#if tripHere}
          <button type="button" class="menu-row" id="planTrip" onclick={() => run(endTrip)}>
            <Icon name="check" size={20} /><span class="menu-row-text">I’m back</span>
            <span class="menu-row-value">Due {formatClock(tripHere.backBy)}</span>
          </button>
        {:else}
          <button type="button" class="menu-row" id="planTrip" onclick={planTrip}>
            <Icon name="messageSquare" size={20} /><span class="menu-row-text">Tell someone you’re going</span><Icon name="chevronRight" size={18} />
          </button>
        {/if}
      </li>
      <li>
        <button type="button" class="menu-row" id="reverseRoute" onclick={() => run(() => reverseRoute(id))}>
          <Icon name="arrowLeftRight" size={20} /><span class="menu-row-text">Reverse direction</span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="editRoute" onclick={() => { menuOpen = false; ui.open({ kind: 'planner', routeId: id }); }}>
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

{#if listsOpen && route}
  <Modal title="Lists" closeLabel="Close" onclose={() => (listsOpen = false)}>
    <ul class="menu-list list-checks">
      {#each [{ id: WANT_LIST, name: 'Want to go' }, { id: FAVOURITE_LIST, name: 'Favourites' }, ...app.lists] as l (l.id)}
        <li>
          <label class="menu-row">
            <input type="checkbox" class="check" data-list={l.id} checked={inList(l.id)} onchange={() => void toggleList(id, l.id)} />
            <span class="menu-row-text">{l.name}</span>
          </label>
        </li>
      {/each}
    </ul>
    <form class="list-new" onsubmit={(e) => { e.preventDefault(); void makeList(newList, id).then(() => (newList = '')); }}>
      <label class="field">
        <span class="t-field-label">A new list, with this route in it</span>
        <input class="input" id="newListName" type="text" maxlength="60" placeholder="Lake District, June" bind:value={newList} />
      </label>
      <button type="submit" class="btn btn-secondary" id="addNewList" disabled={!newList.trim()}><Icon name="plus" size={16} />Add</button>
    </form>
  </Modal>
{/if}

{#if tripOpen && route}
  <Modal title="Tell someone you’re going" closeLabel="Close" onclose={() => (tripOpen = false)}>
    <p class="t-hint">The route, a map and when to expect you, sent the way you choose. Footprint keeps nothing of it but the time.</p>
    <div class="trip-times">
      <label class="field">
        <span class="t-field-label">Starting</span>
        <input class="input" id="tripStart" type="time" bind:value={tripStart} />
      </label>
      <label class="field">
        <span class="t-field-label">Back by</span>
        <input class="input" id="tripBackBy" type="time" bind:value={tripBack} />
      </label>
    </div>
    <p class="t-hint">About {formatDurationWords(estimate)} {type === 'run' ? 'running' : 'walking'}, with time to spare.</p>
    <label class="trip-remind">
      <input type="checkbox" class="check" id="tripReminder" bind:checked={tripReminder} />
      <span>Remind me at that time, in case I forget to say I’m back</span>
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (tripOpen = false)}>Cancel</button>
      <button type="button" class="btn btn-primary" id="shareTrip" disabled={!tripTimes} onclick={() => void shareTrip()}><Icon name="share" size={16} />Share</button>
    </div>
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
