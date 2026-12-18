<script lang="ts">
  // The live screen, laid out for one hand: the map takes the height that's
  // free, three figures read at a glance under it (distance, time, and pace
  // for a run or climb for a hike), the rest in a strip below, and Pin,
  // Pause and Finish docked at the bottom where a thumb is. The header says
  // whether it's recording and how good the GPS fix is. Going back leaves it
  // recording; the chip under the tabs brings it back.
  import { untrack } from 'svelte';
  import { sessionWaypoints } from '../db/store';
  import { turnWords } from '../domain/navigation';
  import type { Waypoint } from '../domain/model';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatClimb, formatDuration, formatGrade, formatPace, formatSpeed, paceUnit, shortDistance, speedUnit } from '../domain/units';
  import { empty, line, lines, point } from '../map/geojson';
  import { keepAwake } from '../platform/screen';
  import { finishActivity, quickPin } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  const units = $derived(app.settings.units);
  const s = $derived(recorder.stats);
  const session = $derived(recorder.session);
  const paused = $derived(recorder.phase === 'paused');
  const isRun = $derived(session?.type === 'run');
  const guide = $derived(recorder.guide);
  const last = $derived(recorder.last);
  const hasHeights = $derived(s?.altitude !== null && s?.altitude !== undefined);

  let following = $state(true);
  let menuOpen = $state(false);
  let finishing = $state(false);
  let pinning = $state(false);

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

  /** One tap: a pin where you stand, with Edit in the toast. */
  async function dropPin() {
    if (!last || !session) {
      ui.notify('Waiting for a position before a pin can be dropped.', 'info');
      return;
    }
    if (pinning) return;
    pinning = true;
    try {
      await quickPin({ sessionId: session.id, latitude: last.latitude, longitude: last.longitude, elevationMeters: s?.altitude ?? last.altitudeMeters });
    } finally {
      pinning = false;
    }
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

  const stateWord = $derived(paused ? 'Paused' : recorder.phase === 'starting' ? 'Starting' : 'Recording');
  const gps = $derived.by(() => {
    if (!last) return { text: 'Finding your position…', weak: true };
    const acc = Math.round(last.accuracyMeters);
    return acc > 35 ? { text: `Weak GPS ±${acc} m`, weak: true } : { text: `GPS ±${acc} m`, weak: false };
  });
</script>

<ScreenHeader title={session?.name ?? 'Recording'} onback={() => ui.close()} backLabel="Back (keeps recording)">
  {#snippet status()}
    <span class="rec-dot" class:is-paused={paused} aria-hidden="true"></span>
    <span class="live-state" class:is-paused={paused} id="liveState">{stateWord}</span>
    <span aria-hidden="true">·</span>
    <span class="live-gps" class:is-weak={gps.weak} id="liveGps">{gps.text}</span>
  {/snippet}
  {#snippet actions()}
    <button type="button" class="btn-icon" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  {/snippet}
</ScreenHeader>

<div class="live">
  <div class="live-map">
    <MapView label="Map of the activity being recorded" ends="start" emptyNotice={!banner && !offRoute} {overlays} {pins} follow={following && last ? [last.longitude, last.latitude] : null} onuserpan={() => (following = false)}>
      <div class="map-controls">
        <button type="button" class="btn-icon map-control" class:is-on={following} aria-pressed={following} aria-label="Follow my position" title="Follow my position" onclick={() => (following = !following)}>
          <Icon name="navigation" size={20} />
        </button>
      </div>

      {#if banner || offRoute}
        {@const b = offRoute ? { type: 'off-route' as const, distance: guide?.offBy ?? 0 } : banner!}
        <div class="notice live-alert" class:is-off-route={b.type === 'off-route'} role="alert" id="guideBanner">
          <Icon name={b.type === 'off-route' ? 'triangleAlert' : b.type === 'turn' ? (b.turn.angle < 0 ? 'cornerUpLeft' : 'cornerUpRight') : b.type === 'arrived' ? 'flag' : 'check'} size={20} />
          <span class="notice-text">
            <span class="notice-title">
              {#if b.type === 'off-route'}Off the route{:else if b.type === 'turn'}{turnWords(b.turn.direction)} in {shortDistance(b.distance, units)}{:else if b.type === 'arrived'}You’ve arrived{:else}Back on the route{/if}
            </span>
            {#if b.type === 'off-route'}<span class="notice-detail">{shortDistance(b.distance, units)} from the line. The map shows the way back.</span>{/if}
          </span>
        </div>
      {:else if guide && guide.nextTurn && guide.nextTurn.distance < 400}
        <p class="map-status live-next t-body-small" id="nextTurn">
          <Icon name={guide.nextTurn.turn.angle < 0 ? 'cornerUpLeft' : 'cornerUpRight'} size={18} />
          {turnWords(guide.nextTurn.turn.direction)} in {shortDistance(guide.nextTurn.distance, units)}
        </p>
      {/if}
    </MapView>
  </div>

  <StatGrid columns={3} label="Now" class="live-primary">
    <StatTile id="liveDistance" label="Distance" unit={distanceUnit(units)} value={distanceValue(s?.distance ?? 0, units)} />
    <StatTile id="liveTime" clock label="Time" value={formatDuration(recorder.elapsedMs)} />
    {#if isRun}
      <StatTile label="Pace" unit={paceUnit(units)} value={formatPace(s?.moving ? s.currentSpeed : null, units)} />
    {:else}
      <StatTile label="Climb" unit={elevationUnit(units)} value={hasHeights ? `+${elevationValue(s?.gain ?? 0, units)}` : '–'} />
    {/if}
  </StatGrid>

  <div class="hairline-grid live-more" role="group" aria-label="More figures" tabindex="-1">
    {#if guide}<StatTile size="secondary" label="To go" unit={distanceUnit(units)} value={distanceValue(guide.remaining, units)} />{/if}
    {#if isRun}
      <StatTile size="secondary" label="Average" unit={paceUnit(units)} value={formatPace(s?.averageSpeed, units)} />
      <StatTile size="secondary" label="Climb" unit={elevationUnit(units)} value={hasHeights ? `+${elevationValue(s?.gain ?? 0, units)}` : '–'} />
    {:else}
      <StatTile size="secondary" label="Speed" unit={speedUnit(units)} value={formatSpeed(s?.moving ? s.currentSpeed : null, units)} />
      <StatTile size="secondary" label="Descent" unit={elevationUnit(units)} value={hasHeights ? `−${elevationValue(s?.loss ?? 0, units)}` : '–'} />
    {/if}
    <StatTile size="secondary" label="Moving" value={formatDuration(s?.movingMs ?? 0)} />
    <StatTile size="secondary" label="Height" unit={elevationUnit(units)} value={formatClimb(s?.altitude, units)} />
    <StatTile size="secondary" label="Grade" value={formatGrade(s?.grade)} />
  </div>

  {#if recorder.profile.length > 1}
    <div class="live-chart">
      <ElevationChart profile={recorder.profile} {units} at={s?.distance ?? null} total={recorder.route?.distanceMeters ?? null} label="Elevation so far" compact />
    </div>
  {/if}

  <ActionBar id="liveControls">
    <button type="button" class="btn btn-muted is-narrow live-pin" id="dropPin" disabled={pinning} onclick={dropPin}><Icon name="mapPin" size={18} />Pin</button>
    {#if paused}
      <button type="button" class="btn btn-secondary" id="finishActivity" disabled={finishing} onclick={finish}><Icon name="square" size={18} />Finish</button>
      <button type="button" class="btn btn-primary" id="resumeActivity" onclick={() => void recorder.resume()}><Icon name="play" size={18} />Resume</button>
    {:else}
      <button type="button" class="btn btn-primary" id="pauseActivity" disabled={recorder.phase === 'starting'} onclick={() => void recorder.pause()}><Icon name="pause" size={18} />Pause</button>
    {/if}
  </ActionBar>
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
