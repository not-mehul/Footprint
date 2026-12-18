<script lang="ts">
  // The live screen: the map following the walker, the numbers that
  // matter for this kind of outing, the climb so far, and Pause, Finish
  // and Drop a pin. Going back leaves it recording; the chip under the
  // tabs brings it back.
  import { untrack } from 'svelte';
  import { sessionWaypoints } from '../db/store';
  import { turnWords } from '../domain/navigation';
  import type { Waypoint } from '../domain/model';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDuration, formatGrade, formatPace, formatSpeed, paceUnit, shortDistance, speedUnit } from '../domain/units';
  import { empty, line, lines, point } from '../map/geojson';
  import { keepAwake } from '../platform/screen';
  import { finishActivity } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import Modal from './ui/Modal.svelte';
  import Icon from './ui/Icon.svelte';

  const units = $derived(app.settings.units);
  const s = $derived(recorder.stats);
  const session = $derived(recorder.session);
  const paused = $derived(recorder.phase === 'paused');
  const isRun = $derived(session?.type === 'run');
  const guide = $derived(recorder.guide);
  const last = $derived(recorder.last);

  let following = $state(true);
  let menuOpen = $state(false);
  let finishing = $state(false);

  // Battery Saver redraws the line every 10 s rather than on every fix.
  let trackShown = $state.raw<[number, number][][]>([]);
  let lastDrawn = 0;
  $effect(() => {
    const track = recorder.track;
    const now = Date.now();
    if (!app.settings.batterySaver || now - lastDrawn > 10_000 || untrack(() => trackShown.length === 0)) {
      trackShown = track;
      lastDrawn = now;
    }
  });

  const overlays = $derived({
    track: lines(trackShown),
    route: recorder.route ? line(recorder.route.coordinates) : empty(),
    position: last ? point(last.longitude, last.latitude, { accuracy: last.accuracyMeters }) : empty(),
  });

  // This activity's pins.
  let waypoints = $state.raw<Waypoint[]>([]);
  $effect(() => {
    void app.revision;
    void ui.waypointDraft;
    const id = session?.id;
    if (id) void sessionWaypoints(id).then((w) => (waypoints = w));
  });
  const pins = $derived(waypoints.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })));

  // The banner: the newest alert, for a while.
  let banner = $state.raw<typeof recorder.alert>(null);
  $effect(() => {
    const a = recorder.alert;
    if (!a) return;
    banner = a;
    const t = setTimeout(() => (banner = null), a.type === 'off-route' ? 20_000 : 8000);
    return () => clearTimeout(t);
  });
  const offRoute = $derived(!!guide?.offRoute);

  $effect(() => {
    if (app.settings.keepScreenOn) return keepAwake();
  });

  // Nothing being recorded (stopped from the notification, say): back out,
  // unless finishing is already taking this screen's place.
  $effect(() => {
    if (recorder.active || finishing) return;
    const t = setTimeout(() => {
      if (!recorder.active && ui.screen?.kind === 'live') ui.close();
    }, 1500);
    return () => clearTimeout(t);
  });

  function dropPin() {
    if (!last || !session) {
      ui.notify('Waiting for a position before a pin can be dropped.', 'info');
      return;
    }
    ui.waypointDraft = { sessionId: session.id, routeId: null, latitude: last.latitude, longitude: last.longitude, elevationMeters: s?.altitude ?? last.altitudeMeters };
  }

  async function finish() {
    finishing = true;
    try {
      await finishActivity();
    } finally {
      finishing = false;
    }
  }

  async function discard() {
    menuOpen = false;
    const ok = await ui.confirm({ title: 'Discard this activity?', message: 'Everything recorded since you started goes, and can’t be brought back.', action: 'Discard', danger: true });
    if (!ok) return;
    await recorder.discard();
    ui.close();
    ui.notify('Discarded. Nothing was kept.', 'info');
  }

  async function stopFollowing() {
    menuOpen = false;
    await recorder.follow(null);
  }

  const gpsHint = $derived.by(() => {
    if (!last) return 'Finding your position…';
    if (last.accuracyMeters > 35) return `Weak signal (±${Math.round(last.accuracyMeters)} m)`;
    return null;
  });
</script>

<header class="screen-header">
  <button type="button" class="btn-icon screen-header-back" aria-label="Back (keeps recording)" onclick={() => ui.close()}>
    <Icon name="chevronLeft" size={22} />
  </button>
  <div class="screen-header-title live-title">
    <span>{session?.name ?? 'Recording'}</span>
    <span class="live-state t-data-small" class:is-paused={paused}>{paused ? 'Paused' : recorder.phase === 'starting' ? 'Starting' : 'Recording'}</span>
  </div>
  <div class="screen-header-actions">
    <button type="button" class="btn-icon" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  </div>
</header>

<div class="live">
  <div class="live-map">
    <MapView label="Map of the activity being recorded" {overlays} {pins} follow={following && last ? [last.longitude, last.latitude] : null} onuserpan={() => (following = false)}>
      <div class="map-controls">
        <button type="button" class="btn-icon map-control" class:is-on={following} aria-pressed={following} aria-label="Follow my position" onclick={() => (following = !following)}>
          <Icon name="navigation" size={20} />
        </button>
      </div>
      {#if gpsHint}<p class="map-status t-data-small" role="status">{gpsHint}</p>{/if}
    </MapView>
  </div>

  {#if banner || offRoute}
    {@const b = offRoute ? { type: 'off-route' as const, distance: guide?.offBy ?? 0 } : banner!}
    <div class="notice live-banner" class:is-error={b.type === 'off-route'} role="alert" id="guideBanner">
      <Icon name={b.type === 'off-route' ? 'triangleAlert' : b.type === 'turn' ? (b.turn.angle < 0 ? 'cornerUpLeft' : 'cornerUpRight') : b.type === 'arrived' ? 'flag' : 'check'} size={20} />
      <span class="notice-text">
        <span class="notice-title">
          {#if b.type === 'off-route'}Off the route{:else if b.type === 'turn'}{turnWords(b.turn.direction)} in {shortDistance(b.distance, units)}{:else if b.type === 'arrived'}You’ve arrived{:else}Back on the route{/if}
        </span>
        {#if b.type === 'off-route'}<span class="notice-detail">{shortDistance(b.distance, units)} from the line. The map shows the way back.</span>{/if}
      </span>
    </div>
  {:else if guide && guide.nextTurn && guide.nextTurn.distance < 400}
    <p class="live-next t-body-small" id="nextTurn">
      <Icon name={guide.nextTurn.turn.angle < 0 ? 'cornerUpLeft' : 'cornerUpRight'} size={18} />
      {turnWords(guide.nextTurn.turn.direction)} in {shortDistance(guide.nextTurn.distance, units)}
    </p>
  {/if}

  <div class="hairline-grid live-stats" class:is-hike={!isRun} aria-live="off">
    <div class="stat-tile is-hero">
      <span class="t-stat hero-figure" id="liveDistance">{distanceValue(s?.distance ?? 0, units)}</span>
      <span class="t-field-label">Distance, {distanceUnit(units)}</span>
    </div>
    <div class="stat-tile">
      <span class="t-stat" id="liveTime">{formatDuration(recorder.elapsedMs)}</span>
      <span class="t-field-label">Time</span>
    </div>
    {#if isRun}
      <div class="stat-tile">
        <span class="t-stat">{formatPace(s?.moving ? s.currentSpeed : null, units)}</span>
        <span class="t-field-label">Pace {paceUnit(units)}</span>
      </div>
      <div class="stat-tile">
        <span class="t-stat">{formatPace(s?.averageSpeed, units)}</span>
        <span class="t-field-label">Average {paceUnit(units)}</span>
      </div>
    {:else}
      <div class="stat-tile">
        <span class="t-stat">{formatSpeed(s?.moving ? s.currentSpeed : null, units)}</span>
        <span class="t-field-label">Speed, {speedUnit(units)}</span>
      </div>
      <div class="stat-tile">
        <span class="t-stat">{formatDuration(s?.movingMs ?? 0)}</span>
        <span class="t-field-label">Moving</span>
      </div>
    {/if}
    <div class="stat-tile">
      <span class="t-stat">{s?.altitude === null || s?.altitude === undefined ? '–' : elevationValue(s.altitude, units)}</span>
      <span class="t-field-label">Height, {elevationUnit(units)}</span>
    </div>
    <div class="stat-tile">
      <span class="t-stat">+{elevationValue(s?.gain ?? 0, units)} <span class="stat-minor">−{elevationValue(s?.loss ?? 0, units)}</span></span>
      <span class="t-field-label">Climb, {elevationUnit(units)}</span>
    </div>
    <div class="stat-tile">
      <span class="t-stat">{formatGrade(s?.grade)}</span>
      <span class="t-field-label">Grade</span>
    </div>
    {#if guide}
      <div class="stat-tile">
        <span class="t-stat">{distanceValue(guide.remaining, units)}</span>
        <span class="t-field-label">To go, {distanceUnit(units)}</span>
      </div>
    {:else if isRun}
      <div class="stat-tile">
        <span class="t-stat">{formatDuration(s?.movingMs ?? 0)}</span>
        <span class="t-field-label">Moving</span>
      </div>
    {/if}
  </div>

  <ElevationChart profile={recorder.profile} {units} at={s?.distance ?? null} total={recorder.route?.distanceMeters ?? null} label="Elevation so far" compact />

  <div class="live-controls">
    <button type="button" class="btn btn-muted live-pin" id="dropPin" onclick={dropPin}><Icon name="mapPin" size={18} />Pin</button>
    {#if paused}
      <button type="button" class="btn btn-secondary" id="finishActivity" disabled={finishing} onclick={finish}><Icon name="square" size={18} />Finish</button>
      <button type="button" class="btn btn-primary" id="resumeActivity" onclick={() => void recorder.resume()}><Icon name="play" size={18} />Resume</button>
    {:else}
      <button type="button" class="btn btn-primary live-pause" id="pauseActivity" disabled={recorder.phase === 'starting'} onclick={() => void recorder.pause()}><Icon name="pause" size={18} />Pause</button>
    {/if}
  </div>
  {#if !paused}<p class="t-hint live-hint">Pause to finish.</p>{/if}
</div>

{#if menuOpen}
  <Modal title={session?.name ?? 'Activity'} closeLabel="Close" onclose={() => (menuOpen = false)}>
    <ul class="menu-list">
      {#if recorder.route}
        <li>
          <button type="button" class="menu-row" onclick={stopFollowing}>
            <Icon name="route" size={20} /><span class="menu-row-text">Stop following {recorder.route.name}</span>
          </button>
        </li>
      {/if}
      <li>
        <button type="button" class="menu-row" onclick={() => void app.set({ batterySaver: !app.settings.batterySaver }).then(() => recorder.settingsChanged())}>
          <Icon name="battery" size={20} /><span class="menu-row-text">Battery Saver</span><span class="menu-row-value">{app.settings.batterySaver ? 'On' : 'Off'}</span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row is-danger" id="discardActivity" onclick={discard}>
          <Icon name="trash" size={20} /><span class="menu-row-text">Discard activity</span>
        </button>
      </li>
    </ul>
  </Modal>
{/if}
