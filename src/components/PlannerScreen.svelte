<script lang="ts">
  // The planner: tap the map to add points. Each leg follows the trails
  // (from the map's own tiles, offline) or goes straight (Freehand), and
  // the distance and climb add up as it grows. Undo takes back the last
  // point; Save keeps it as a route to follow.
  import { fitSegments, LoadingIndicator } from 'dusk-dawn';
  import { getRoute, putRoute } from '../db/store';
  import { boundsOf, cumulativeDistances, lineLength, pointAlong, resample } from '../domain/geo';
  import type { Coord, PlanLeg, PlannedRoute } from '../domain/model';
  import { lineClimb } from '../domain/stats';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue } from '../domain/units';
  import { elevations } from '../map/dem';
  import { empty, point, type FC } from '../map/geojson';
  import { trailLeg } from '../map/trails';
  import { makeRoute } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import Modal from './ui/Modal.svelte';

  let { routeId }: { routeId: string | null } = $props();

  let legs = $state.raw<PlanLeg[]>([]);
  let mode = $state<'trail' | 'free'>('trail');
  let routing = $state(false);
  let editing = $state.raw<PlannedRoute | null>(null);
  let naming = $state(false);
  let name = $state('');
  let saving = $state(false);
  const remembered = app.settings.lastView && app.settings.lastView.zoom >= 5 ? app.settings.lastView : null;
  // A new plan opens where the map was left, else on the newest route.
  let fit = $state.raw<[number, number, number, number] | null>(null);
  $effect(() => {
    if (!routeId && !remembered && app.routes[0]) fit = boundsOf(app.routes[0].coordinates);
  });
  let heights = $state.raw<(number | null)[]>([]);

  // Editing a route: its plan if it was planned here, else its line as one freehand leg.
  $effect(() => {
    if (!routeId) return;
    void getRoute(routeId).then((r) => {
      if (!r) return;
      editing = r;
      name = r.name;
      const first = r.coordinates[0]!;
      const last = r.coordinates[r.coordinates.length - 1]!;
      legs = r.plan?.length ? r.plan : [{ to: [first[0], first[1]], mode: 'free', coordinates: [first] }, { to: [last[0], last[1]], mode: 'free', coordinates: r.coordinates }];
      fit = boundsOf(r.coordinates);
    });
  });

  /** The whole line, legs joined without doubling their shared points. */
  const coords = $derived.by(() => {
    const out: Coord[] = [];
    for (const leg of legs) for (const c of leg.coordinates) {
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) out.push([c[0], c[1]]);
    }
    return out;
  });
  const length = $derived(lineLength(coords));

  // Heights along the line, from the terrain tiles, a moment after it changes.
  $effect(() => {
    const line = coords;
    if (line.length < 2) {
      heights = [];
      return;
    }
    const t = setTimeout(() => {
      void elevations(line.map((c) => [c[0], c[1]])).then((h) => {
        if (line === coords) heights = h;
      });
    }, 250);
    return () => clearTimeout(t);
  });
  const climb = $derived(lineClimb(heights));
  const profile = $derived.by(() => {
    const out: [number, number][] = [];
    let d = 0;
    for (let i = 0; i < coords.length && i < heights.length; i++) {
      if (i > 0) d += lineLength([coords[i - 1]!, coords[i]!]);
      const h = heights[i];
      if (h !== null && h !== undefined) out.push([d, h]);
    }
    return out;
  });

  let scrubAt = $state<number | null>(null);
  const cursor = $derived.by(() => {
    if (scrubAt === null || coords.length < 2) return empty();
    const p = pointAlong(coords, cumulativeDistances(coords), scrubAt);
    return p ? point(p.point[0], p.point[1]) : empty();
  });

  const overlays = $derived({
    cursor,
    plan: {
      type: 'FeatureCollection',
      features: [
        ...legs.slice(1).map((l) => ({ type: 'Feature' as const, properties: { mode: l.mode }, geometry: { type: 'LineString' as const, coordinates: l.coordinates.map((c) => [c[0], c[1]]) } })),
        ...legs.map((l, i) => ({ type: 'Feature' as const, properties: { index: i }, geometry: { type: 'Point' as const, coordinates: l.to } })),
      ],
    } satisfies FC,
  });

  const REASON = {
    'no-trail': 'No trail joins those points on the map, so that leg goes straight.',
    'too-far': 'Too far for one leg along the trails; it goes straight. Add points between.',
    'no-map': 'No map here yet to find trails in (open it online once, or download it), so that leg goes straight.',
  };

  async function add(at: [number, number]) {
    if (routing) return;
    const last = legs[legs.length - 1];
    if (!last) {
      legs = [{ to: at, mode, coordinates: [at] }];
      return;
    }
    let leg: PlanLeg = { to: at, mode: 'free', coordinates: resample([last.to, at], 25) };
    if (mode === 'trail') {
      routing = true;
      try {
        const r = await trailLeg(last.to, at, { onlineRouting: app.settings.onlineRouting });
        if (r.coordinates) {
          // Joined to the tapped points, so the line runs from point to point.
          leg = { to: at, mode: 'trail', coordinates: [last.to, ...r.coordinates, at] };
        } else ui.notify(REASON[r.reason], 'info');
      } finally {
        routing = false;
      }
    }
    legs = [...legs, leg];
  }

  function undo() {
    legs = legs.slice(0, -1);
  }

  async function clear() {
    if (legs.length > 2 && !(await ui.confirm({ title: 'Clear the plan?', message: 'Every point goes; the saved route, if this is one, stays as it was.', action: 'Clear', danger: true }))) return;
    legs = [];
  }

  function askName() {
    if (coords.length < 2) return;
    if (!name) name = `Route ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
    naming = true;
  }

  async function save() {
    if (saving) return;
    saving = true;
    try {
      const withHeights: Coord[] = coords.map((c, i) => {
        const h = heights[i];
        return h === null || h === undefined ? [c[0], c[1]] : [c[0], c[1], h];
      });
      const made = makeRoute(name.trim() || 'Planned route', editing?.source ?? 'planned', withHeights, legs);
      if (!made) return;
      const route: PlannedRoute = editing ? { ...made, id: editing.id, source: editing.source, createdAt: editing.createdAt } : made;
      await putRoute(route);
      await app.refresh();
      naming = false;
      if (editing) {
        ui.close();
        ui.notify(`Saved “${route.name}”.`, 'success');
      } else {
        ui.go('routes');
        ui.open({ kind: 'route', id: route.id });
        ui.notify(`Saved “${route.name}”.`, 'success');
      }
    } finally {
      saving = false;
    }
  }
</script>

<ScreenHeader title={editing ? `Edit ${editing.name}` : 'Plan a route'} onback={() => ui.close()}>
  {#snippet actions()}
    <button type="button" class="btn-icon" aria-label="Undo the last point" title="Undo" disabled={!legs.length || routing} onclick={undo}><Icon name="undo" size={20} /></button>
    <button type="button" class="btn-icon" aria-label="Clear the plan" title="Clear" disabled={!legs.length || routing} onclick={clear}><Icon name="trash" size={20} /></button>
  {/snippet}
</ScreenHeader>

<div class="planner">
  <div class="segmented full planner-mode" role="radiogroup" aria-label="How the next leg is drawn" use:fitSegments>
    <button type="button" role="radio" aria-checked={mode === 'trail'} id="modeTrail" onclick={() => (mode = 'trail')}><Icon name="footprints" size={16} />Follow trails</button>
    <button type="button" role="radio" aria-checked={mode === 'free'} id="modeFree" onclick={() => (mode = 'free')}><Icon name="ruler" size={16} />Freehand</button>
  </div>

  <div class="planner-map">
    <MapView label="Planning map. Tap to add a point." {overlays} {fit} center={remembered?.center ?? null} zoom={Math.max(13, remembered?.zoom ?? 13)} onmapclick={(at) => void add(at)}>
      {#if routing}<div class="map-status"><LoadingIndicator label="Finding the trail" /></div>{/if}
      {#if !legs.length}<p class="map-status t-body-small">Tap the map where the route starts.</p>{/if}
    </MapView>
  </div>

  {#if profile.length > 1}
    <ElevationChart {profile} units={app.settings.units} label="Elevation along the plan" compact onscrub={(d) => (scrubAt = d)} />
  {/if}

  <ActionBar>
    {#snippet summary()}
      <div class="plan-summary">
        <span class="t-stat" id="planDistance">{distanceValue(length, app.settings.units)} <span class="t-data-small">{distanceUnit(app.settings.units)}</span></span>
        <span class="t-data-small">{heights.some((h) => h !== null) ? `+${elevationValue(climb.gain, app.settings.units)} ${elevationUnit(app.settings.units)}` : 'No heights yet'}</span>
      </div>
    {/snippet}
    <button type="button" class="btn btn-primary" id="savePlan" disabled={coords.length < 2 || routing} onclick={askName}><Icon name="save" size={18} />Save</button>
  </ActionBar>
</div>

{#if naming}
  <Modal title={editing ? 'Save changes' : 'Save route'} closeLabel="Close" onclose={() => (naming = false)}>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="planName" type="text" maxlength="120" bind:value={name} />
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (naming = false)}>Cancel</button>
      <button type="button" class="btn btn-primary" id="confirmSavePlan" disabled={saving || !name.trim()} onclick={save}>Save</button>
    </div>
  </Modal>
{/if}
