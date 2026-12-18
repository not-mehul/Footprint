<script lang="ts">
  // An activity's summary: its map, the figures, the climb, the splits and
  // the pins dropped along the way. The More menu (style.md §8.24) holds
  // export, sharing, Health Connect, keeping it as a route, and delete.
  import { countUp } from 'dusk-dawn';
  import { getSession, sessionPoints, sessionWaypoints } from '../db/store';
  import { boundsOf } from '../domain/geo';
  import type { Session, TrackPoint, Waypoint } from '../domain/model';
  import { computeStats } from '../domain/stats';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatClimb, formatClock, formatDay, formatDuration, formatPace, formatSpeed, paceLabel, speedUnit, splitPace, splitUnit, statLabel } from '../domain/units';
  import { lines } from '../map/geojson';
  import { isNative } from '../platform/native';
  import { CATEGORY } from '../lib/categories';
  import { exportActivity, removeActivity, renameActivity, saveActivityAsRoute, sendToHealth, type ExportFormat } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import { putSession } from '../db/store';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import ExportActions from './ui/ExportActions.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  let { id, fresh = false }: { id: string; fresh?: boolean } = $props();

  let session = $state.raw<Session | null>(null);
  let points = $state.raw<TrackPoint[]>([]);
  let waypoints = $state.raw<Waypoint[]>([]);
  let missing = $state(false);
  let menuOpen = $state(false);
  let editing = $state(false);
  let busy = $state(false);

  $effect(() => {
    void app.revision;
    void ui.waypointDraft;
    void Promise.all([getSession(id), sessionPoints(id), sessionWaypoints(id)]).then(([s, p, w]) => {
      if (!s) {
        missing = true;
        return;
      }
      session = s;
      points = p;
      waypoints = w;
    });
  });
  $effect(() => {
    if (missing) ui.close();
  });

  const units = $derived(app.settings.units);
  const computed = $derived(session ? computeStats(points, session.type, splitUnit(units), session.barometric) : null);
  const track = $derived.by(() => {
    const out: [number, number][][] = [];
    let seg = -1;
    for (const p of points) {
      if (p.accuracyMeters > 50) continue;
      if (p.segment !== seg) {
        out.push([]);
        seg = p.segment;
      }
      out[out.length - 1]!.push([p.longitude, p.latitude]);
    }
    return out;
  });
  const fit = $derived(boundsOf([...track.flat(), ...waypoints.map((w) => [w.longitude, w.latitude] as [number, number])]));
  const pins = $derived(waypoints.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })));
  const isRun = $derived(session?.type === 'run');
  const avgSpeed = $derived(session && session.movingTimeMs > 0 ? session.totalDistanceMeters / (session.movingTimeMs / 1000) : null);
  const hasHeights = $derived(!!computed && computed.stats.maxAltitude !== null);
  const fastest = $derived(computed ? Math.min(...computed.splits.filter((s) => s.complete).map((s) => s.ms / s.meters)) : Infinity);

  function openPin(pinId: string) {
    const w = waypoints.find((x) => x.id === pinId);
    if (w) ui.waypointDraft = { id: w.id, sessionId: w.sessionId, routeId: null, latitude: w.latitude, longitude: w.longitude, elevationMeters: w.elevationMeters };
  }

  async function run(fn: () => Promise<unknown>) {
    menuOpen = false;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  const exportAs = (format: ExportFormat, how: 'share' | 'save') => run(() => exportActivity(id, format, how));

  async function remove() {
    menuOpen = false;
    ui.close();
    await removeActivity(id);
  }

  let name = $state('');
  let note = $state('');
  function startEdit() {
    menuOpen = false;
    name = session?.name ?? '';
    note = session?.note ?? '';
    editing = true;
  }
  async function saveEdit() {
    if (!session) return;
    await renameActivity(id, name);
    const s = await getSession(id);
    if (s) await putSession({ ...s, note: note.trim() });
    await app.refresh();
    editing = false;
  }
</script>

<ScreenHeader title={session?.name ?? ''} onback={() => ui.close()}>
  {#snippet actions()}
    <button type="button" class="btn-icon" id="activityMore" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  {/snippet}
</ScreenHeader>

{#if session && computed}
  <main class="summary stack">
    <p class="eyebrow">{formatDay(session.startTime)} · {formatClock(session.startTime)}{session.endTime ? `–${formatClock(session.endTime)}` : ''}</p>
    {#if fresh}<p class="t-tagline summary-kept">Kept on this phone.</p>{/if}

    <div class="summary-map">
      <MapView label="Map of {session.name}" overlays={{ track: lines(track) }} {pins} {fit} still onpinclick={openPin} />
    </div>

    <StatGrid columns={3} label="Figures">
      <StatTile size="hero" wide label={statLabel('Distance', distanceUnit(units))}>
        <span class="t-display-emphasized hero-figure" use:countUp={{ value: Number(distanceValue(session.totalDistanceMeters, units)), decimals: 2 }}>{distanceValue(session.totalDistanceMeters, units)}</span>
      </StatTile>
      <StatTile label="Moving time" value={formatDuration(session.movingTimeMs)} />
      <StatTile label={isRun ? statLabel('Pace', paceLabel(units)) : statLabel('Speed', speedUnit(units))} value={isRun ? formatPace(avgSpeed, units) : formatSpeed(avgSpeed, units)} />
      <StatTile label="Elapsed" value={formatDuration(session.elapsedTimeMs)} />
      <StatTile label={statLabel('Climb', elevationUnit(units))} value={hasHeights ? `+${elevationValue(session.elevationGainMeters, units)}` : '–'} />
      <StatTile label={statLabel('Descent', elevationUnit(units))} value={hasHeights ? `−${elevationValue(session.elevationLossMeters, units)}` : '–'} />
      <StatTile label={statLabel('Highest', elevationUnit(units))} value={formatClimb(computed.stats.maxAltitude, units)} />
    </StatGrid>

    {#if session.note}<p class="summary-note t-body-small">{session.note}</p>{/if}

    <h2 class="t-section-label section-label">Elevation</h2>
    <div class="panel chart-panel">
      <ElevationChart profile={computed.profile} {units} label="Elevation profile" />
      {#if !session.barometric}<p class="t-hint">Heights from GPS, smoothed. A phone with a barometer measures climb more finely.</p>{/if}
    </div>

    {#if computed.splits.length > 1}
      <h2 class="t-section-label section-label">Splits</h2>
      <div class="panel splits-panel">
        <table class="splits">
          <thead>
            <tr><th scope="col">{distanceUnit(units)}</th><th scope="col">Pace</th><th scope="col">Time</th><th scope="col">Climb</th></tr>
          </thead>
          <tbody>
            {#each computed.splits as sp (sp.index)}
              <tr class:is-fastest={sp.complete && sp.ms / sp.meters === fastest}>
                <th scope="row">{sp.complete ? sp.index : distanceValue(sp.meters, units)}</th>
                <td class="tabular">{splitPace(sp.meters, sp.ms, units)}</td>
                <td class="tabular">{formatDuration(sp.ms)}</td>
                <td class="tabular">{sp.gain >= 1 ? `+${elevationValue(sp.gain, units)}` : ''}{sp.loss >= 1 ? ` −${elevationValue(sp.loss, units)}` : ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

    {#if waypoints.length}
      <h2 class="t-section-label section-label">Pins</h2>
      <ul class="panel menu-list pin-list">
        {#each waypoints as w (w.id)}
          <li>
            <button type="button" class="menu-row" onclick={() => openPin(w.id)}>
              <Icon name={CATEGORY[w.category].icon} size={20} />
              <span class="menu-row-text">{w.name}{#if w.note}<span class="t-hint pin-note">{w.note}</span>{/if}</span>
              <Icon name="chevronRight" size={18} />
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <p class="t-hint summary-foot">
      {points.length.toLocaleString()} points{session.barometric ? ', heights from the barometer' : ''}{session.syncedToHealthConnect ? '. Sent to Health Connect' : ''}.
    </p>
  </main>
{/if}

{#if menuOpen && session}
  <Modal title={session.name} closeLabel="Close" onclose={() => (menuOpen = false)}>
    <ExportActions busy={busy} onexport={(f, how) => void exportAs(f, how)} onhealth={isNative() ? () => void run(() => sendToHealth(id)) : null} />
    <ul class="menu-list">
      <li>
        <button type="button" class="menu-row" onclick={() => void run(() => saveActivityAsRoute(id))}>
          <Icon name="route" size={20} /><span class="menu-row-text">Keep as a route</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" onclick={startEdit}>
          <Icon name="pencil" size={20} /><span class="menu-row-text">Name and note</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row is-danger" id="deleteActivity" onclick={remove}>
          <Icon name="trash" size={20} /><span class="menu-row-text">Delete</span>
        </button>
      </li>
    </ul>
  </Modal>
{/if}

{#if editing}
  <Modal title="Name and note" closeLabel="Close" onclose={() => (editing = false)}>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="activityName" type="text" maxlength="120" bind:value={name} />
    </label>
    <label class="field">
      <span class="t-field-label">Note</span>
      <textarea class="textarea" rows="3" maxlength="4000" placeholder="Legs heavy after the switchbacks." bind:value={note}></textarea>
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (editing = false)}>Cancel</button>
      <button type="button" class="btn btn-primary" disabled={!name.trim()} onclick={saveEdit}>Save</button>
    </div>
  </Modal>
{/if}
