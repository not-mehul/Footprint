<script lang="ts">
  // The planner: tap the map to add points. Each leg follows the trails
  // (from the map's own tiles, offline) or goes straight (Freehand).
  // Drag a point to move it, tap the line to add one there, tap a point to
  // remove it or change how its leg is drawn. Tools close the loop, go out
  // and back, turn it round, or add a pin. Distance, climb, time and
  // difficulty add up as it grows; Undo takes back each change.
  import { fitSegments, LoadingIndicator } from 'dusk-dawn';
  import type { MapLayerMouseEvent, MapLayerTouchEvent, MapMouseEvent, MapTouchEvent, Map as MlMap } from 'maplibre-gl';
  import { getRoute, putRoute, routeWaypoints } from '../db/store';
  import { boundsOf, cumulativeDistances, pointAlong } from '../domain/geo';
  import { newId, WAYPOINT_CATEGORIES, type Coord, type PlanLeg, type PlannedRoute, type Waypoint, type WaypointCategory } from '../domain/model';
  import { closeLoop, insertPoint, legsFromLine, movePoint, outAndBack, removePoint, reverseLegs, setLegMode, straightLeg, type Edit } from '../domain/planEdit';
  import { estimateMs, lineClimb, recentRunSpeed } from '../domain/stats';
  import { DIFFICULTY_WORDS, difficulty, wayMix } from '../domain/trail';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDurationWords } from '../domain/units';
  import { CATEGORY } from '../lib/categories';
  import { elevations } from '../map/dem';
  import { empty, point, type FC } from '../map/geojson';
  import { routeWays, trailLeg } from '../map/trails';
  import { currentPosition, locationState } from '../platform/tracker';
  import { makeRoute } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView, { type MapHit } from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';

  let { routeId }: { routeId: string | null } = $props();

  let legs = $state.raw<PlanLeg[]>([]);
  /** Earlier plans, for Undo. */
  let history = $state.raw<PlanLeg[][]>([]);
  let mode = $state<'trail' | 'free'>('trail');
    let editing = $state.raw<PlannedRoute | null>(null);
  let naming = $state(false);
  let toolsOpen = $state(false);
  let name = $state('');
  let saving = $state(false);
  /** The point tapped, for its card. */
  let selected = $state<number | null>(null);
  const remembered = app.settings.lastView && app.settings.lastView.zoom >= 5 ? app.settings.lastView : null;
  // A new plan opens where the map was left, else on the newest route.
  let fit = $state.raw<[number, number, number, number] | null>(null);
  $effect(() => {
    if (!routeId && !remembered && app.routes[0]) fit = boundsOf(app.routes[0].coordinates);
  });
  // With nothing to go on, around where you are, if location is allowed.
  let located = false;
  $effect(() => {
    if (located || routeId || remembered || app.routes.length) return;
    located = true;
    void locationState().then(async (s) => {
      const pos = s === 'granted' ? await currentPosition() : null;
      if (!pos || fit || legs.length) return;
      const { latitude: lat, longitude: lon } = pos.coords;
      fit = [lon - 0.02, lat - 0.012, lon + 0.02, lat + 0.012];
    });
  });
  let heights = $state.raw<(number | null)[]>([]);

  // Pins: new ones are kept with the route when it's saved; a saved route's own pins open in the pin sheet.
  interface PlanPin {
    id: string;
    lat: number;
    lon: number;
    category: WaypointCategory;
    name: string;
  }
  let newPins = $state.raw<PlanPin[]>([]);
  let savedPins = $state.raw<Waypoint[]>([]);
  let pinMode = $state(false);
  let pinDraft = $state.raw<{ lat: number; lon: number } | null>(null);
  let pinCategory = $state<WaypointCategory>('water');
  let pinName = $state('');

  // Editing a route: its plan if it was planned here, else its line made into legs, solid where it follows the trails.
  $effect(() => {
    if (!routeId) return;
    const id = routeId;
    void getRoute(id).then(async (r) => {
      if (!r) return;
      editing = r;
      name = r.name;
      fit = boundsOf(r.coordinates);
      savedPins = await routeWaypoints(id);
      if (r.plan?.length) {
        legs = r.plan;
        return;
      }
      legs = legsFromLine(r.coordinates);
      const ways = await routeWays(r.coordinates).catch(() => null);
      if (!ways || history.length) return;
      legs = legsFromLine(r.coordinates, (stretch) => {
        const m = wayMix(stretch, ways);
        const total = Object.values(m.metres).reduce((a, b) => a + b, 0);
        return total && m.metres['off-network'] / total < 0.25 ? 'trail' : 'free';
      });
    });
  });
  $effect(() => {
    if (ui.waypointDraft === null && routeId) void routeWaypoints(routeId).then((w) => (savedPins = w));
  });

  /** The whole line, legs joined without doubling their shared points. */
  const coords = $derived.by(() => {
    const out: Coord[] = [];
    for (const leg of legs)
      for (const c of leg.coordinates) {
        const prev = out[out.length - 1];
        if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) out.push([c[0], c[1]]);
      }
    return out;
  });
  const cum = $derived(cumulativeDistances(coords));
  const length = $derived(cum[cum.length - 1] ?? 0);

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
  const hasHeights = $derived(heights.some((h) => h !== null));
  const climb = $derived(lineClimb(heights));
  const profile = $derived.by(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < coords.length && i < heights.length; i++) {
      const h = heights[i];
      if (h !== null && h !== undefined) out.push([cum[i]!, h]);
    }
    return out;
  });
  const type = $derived(app.settings.lastActivityType);
  const estimate = $derived(estimateMs(length, hasHeights ? climb.gain : 0, type, recentRunSpeed(app.sessions)));
  const grade = $derived(hasHeights && length > 0 ? difficulty(length, climb.gain) : null);

  let scrubAt = $state<number | null>(null);
  const cursor = $derived.by(() => {
    if (scrubAt === null || coords.length < 2) return empty();
    const p = pointAlong(coords, cum, scrubAt);
    return p ? point(p.point[0], p.point[1]) : empty();
  });

  // A point being dragged: where it is now, its legs drawn straight to it until it's let go.
  let drag = $state.raw<{ index: number; at: [number, number] } | null>(null);
  const shown = $derived.by(() => {
    if (!drag) return legs;
    const d = drag;
    return legs.map((l, i): PlanLeg => {
      if (i === d.index) return { ...l, to: d.at, coordinates: i === 0 ? [d.at] : [legs[i - 1]!.to, d.at] };
      if (i === d.index + 1) return { ...l, coordinates: [d.at, l.to] };
      return l;
    });
  });

  const overlays = $derived({
    cursor,
    plan: {
      type: 'FeatureCollection',
      features: [
        ...shown.slice(1).map((l, i) => ({ type: 'Feature' as const, properties: { mode: drag && (i + 1 === drag.index || i === drag.index) ? 'free' : l.mode, leg: i + 1 }, geometry: { type: 'LineString' as const, coordinates: l.coordinates.map((c) => [c[0], c[1]]) } })),
        ...shown.map((l, i) => ({ type: 'Feature' as const, properties: { index: i, selected: i === selected }, geometry: { type: 'Point' as const, coordinates: l.to } })),
      ],
    } satisfies FC,
  });
  const pins = $derived([
    ...savedPins.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })),
    ...newPins.map((p) => ({ id: p.id, lon: p.lon, lat: p.lat, category: p.category, name: p.name })),
  ]);

  const REASON = {
    'no-trail': 'No trail joins those points on the map, so that leg goes straight.',
    'too-far': 'Over about 50 km for one leg: it goes straight. Add points between, or switch on online trail-finding.',
    'no-map': 'No map here yet to find trails in (open it online once, or download it), so that leg goes straight.',
  };

  async function drawLeg(from: [number, number], to: [number, number], how: PlanLeg['mode']): Promise<PlanLeg> {
    if (how === 'free') return straightLeg(from, to);
    const r = await trailLeg(from, to, { onlineRouting: app.settings.onlineRouting });
    if (r.coordinates) return { to, mode: 'trail', coordinates: [from, ...r.coordinates, to] };
    ui.notify(REASON[r.reason], 'info');
    return straightLeg(from, to);
  }

  /** Legs being drawn. */
  let pending = $state(0);
  const routing = $derived(pending > 0);
  const same = (p: readonly number[] | undefined, q: readonly number[]) => !!p && p[0] === q[0] && p[1] === q[1];

  /**
   * Applies an edit, remembers the plan before it for Undo, and draws the legs it changed. Each changed leg
   * shows straight at once; its trail line replaces it when found, wherever that leg is by then (taps can
   * keep coming meanwhile, and Undo can take it away).
   */
  function apply(edit: Edit) {
    history = [...history.slice(-49), legs];
    legs = edit.legs.map((l, j) => (edit.dirty.includes(j) ? { ...l, coordinates: placeholder(edit.legs, j) } : l));
    for (const j of edit.dirty) {
      const from = legs[j - 1]?.to;
      const leg = legs[j];
      if (!from || !leg) continue;
      if (leg.mode === 'free') {
        legs = legs.map((l, k) => (k === j ? straightLeg(from, leg.to) : l));
        continue;
      }
      pending++;
      void drawLeg(from, leg.to, leg.mode)
        .then((drawn) => {
          const k = legs.findIndex((l, i) => i > 0 && l.mode === leg.mode && same(l.to, leg.to) && same(legs[i - 1]!.to, from));
          if (k > 0) legs = legs.map((l, i) => (i === k ? drawn : l));
        })
        .finally(() => pending--);
    }
  }
  function placeholder(all: readonly PlanLeg[], j: number): Coord[] {
    const from = all[j - 1]?.to;
    return from ? [[from[0], from[1]], [all[j]!.to[0], all[j]!.to[1]]] : [[all[j]!.to[0], all[j]!.to[1]]];
  }

  function add(at: [number, number]) {
    if (!legs.length) {
      history = [...history, legs];
      legs = [{ to: at, mode, coordinates: [at] }];
      return;
    }
    apply({ legs: [...legs, { to: at, mode, coordinates: [] }], dirty: [legs.length] });
  }

  function undo() {
    const before = history[history.length - 1];
    if (!before) return;
    history = history.slice(0, -1);
    legs = before;
    selected = null;
  }

  async function clear() {
    if (legs.length > 2 && !(await ui.confirm({ title: 'Clear the plan?', message: 'Every point goes; the saved route, if this is one, stays as it was.', action: 'Clear', danger: true }))) return;
    history = [...history, legs];
    legs = [];
    selected = null;
  }

  // Taps: a point opens its card, the line gets a point where it's tapped, the map gets a new point (or a pin).
  let justDragged = false;
  let drawnPoints = $state(0);
  let framed = $state(false);
  function tapFeature(hit: MapHit) {
    if (justDragged) return;
    if (hit.layer === 'plan-points') {
      const i = Number(hit.properties.index);
      selected = selected === i ? null : i;
    } else if (hit.layer === 'plan-line' && !pinMode) {
      const leg = Number(hit.properties.leg);
      selected = null;
      apply(insertPoint(legs, leg, hit.at));
      selected = leg;
    } else tapMap(hit.at);
  }
  function tapMap(at: [number, number]) {
    if (justDragged) return;
    if (pinMode) {
      pinDraft = { lon: at[0], lat: at[1] };
      pinName = '';
      pinMode = false;
      return;
    }
    if (selected !== null) {
      selected = null;
      return;
    }
    void add(at);
  }

  /** Points are dragged with a finger or the mouse; the map holds still meanwhile. */
  function setupDrag(m: MlMap) {
    // A second tap is a point, or opens one, not a zoom.
    m.doubleClickZoom.disable();
    // How many points the map has drawn, and whether it has framed the plan's area, for tests to wait on.
    m.on('idle', () => {
      drawnPoints = legs.length;
      framed = !!(fit || remembered || routeId);
    });
    const begin = (e: MapLayerMouseEvent | MapLayerTouchEvent) => {
      if ('points' in e && e.points.length !== 1) return;
      const f = e.features?.[0];
      if (!f) return;
      e.preventDefault();
      const index = Number(f.properties.index);
      let moved = false;
      const touch = e.type === 'touchstart';
      const move = (ev: MapMouseEvent | MapTouchEvent) => {
        moved = true;
        drag = { index, at: [ev.lngLat.lng, ev.lngLat.lat] };
      };
      const end = () => {
        m.off(touch ? 'touchmove' : 'mousemove', move);
        m.getCanvas().style.cursor = '';
        const d = drag;
        drag = null;
        if (moved && d) {
          justDragged = true;
          setTimeout(() => (justDragged = false), 350);
          selected = null;
          apply(movePoint(legs, d.index, d.at));
        }
      };
      m.getCanvas().style.cursor = 'grabbing';
      m.on(touch ? 'touchmove' : 'mousemove', move);
      m.once(touch ? 'touchend' : 'mouseup', end);
    };
    m.on('mousedown', 'plan-points', begin);
    m.on('touchstart', 'plan-points', begin);
    m.on('mouseenter', 'plan-points', () => (m.getCanvas().style.cursor = 'grab'));
    m.on('mouseleave', 'plan-points', () => (m.getCanvas().style.cursor = ''));
  }

  // The tools.
  function tool(edit: () => Edit) {
    toolsOpen = false;
    selected = null;
    apply(edit());
  }

  function removeSelected() {
    if (selected === null) return;
    const i = selected;
    selected = null;
    apply(removePoint(legs, i));
  }

  function pointName(i: number) {
    if (i === 0) return 'Start';
    if (i === legs.length - 1) return 'Finish';
    return `Point ${i + 1} of ${legs.length}`;
  }

  function keepPin() {
    if (!pinDraft) return;
    newPins = [...newPins, { id: newId(), lat: pinDraft.lat, lon: pinDraft.lon, category: pinCategory, name: pinName.trim() || CATEGORY[pinCategory].label }];
    pinDraft = null;
  }

  async function openPin(id: string) {
    const fresh = newPins.find((p) => p.id === id);
    if (fresh) {
      const ok = await ui.confirm({ title: `Remove “${fresh.name}”?`, message: 'The pin goes from the plan.', action: 'Remove', danger: true });
      if (ok) newPins = newPins.filter((p) => p.id !== id);
      return;
    }
    const w = savedPins.find((p) => p.id === id);
    if (w) ui.waypointDraft = { id: w.id, sessionId: null, routeId: w.routeId, latitude: w.latitude, longitude: w.longitude, elevationMeters: w.elevationMeters };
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
      const now = Date.now();
      const waypoints: Waypoint[] = newPins.map((p) => ({ id: p.id, sessionId: null, routeId: route.id, name: p.name, note: '', category: p.category, latitude: p.lat, longitude: p.lon, elevationMeters: null, createdAt: now, updatedAt: now }));
      await putRoute(route, waypoints);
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
    <button type="button" class="btn-icon" id="undoPlan" aria-label="Undo" title="Undo" disabled={!history.length} onclick={undo}><Icon name="undo" size={20} /></button>
    <button type="button" class="btn-icon" id="planTools" aria-label="Plan tools" title="Tools" onclick={() => (toolsOpen = true)}><Icon name="spline" size={20} /></button>
  {/snippet}
</ScreenHeader>

<div class="planner">
  <div class="segmented full planner-mode" role="radiogroup" aria-label="How new legs are drawn" use:fitSegments>
    <button type="button" role="radio" aria-checked={mode === 'trail'} id="modeTrail" onclick={() => (mode = 'trail')}><Icon name="footprints" size={16} />Follow trails</button>
    <button type="button" role="radio" aria-checked={mode === 'free'} id="modeFree" onclick={() => (mode = 'free')}><Icon name="ruler" size={16} />Freehand</button>
  </div>

  <div class="planner-map" data-points={drawnPoints} data-framed={framed ? '' : undefined}>
    <MapView
      label="Planning map. Tap to add a point, tap the line to add one on it, drag a point to move it."
      {overlays}
      {pins}
      {fit}
      center={remembered?.center ?? null}
      zoom={Math.max(13, remembered?.zoom ?? 13)}
      clickLayers={['plan-points', 'plan-line']}
      onfeatureclick={tapFeature}
      onmapclick={tapMap}
      onpinclick={(id) => void openPin(id)}
      onready={setupDrag}
    >
      {#if routing}<div class="map-status is-low"><LoadingIndicator label="Finding the trail" /></div>{:else if pinMode}
        <p class="map-status is-low t-body-small" id="pinHint">Tap where the pin goes.</p>
      {:else if !legs.length}
        <p class="map-status is-low t-body-small">Tap where the route starts.</p>
      {/if}
      {#if selected !== null && legs[selected]}
        {@const i = selected}
        <div class="map-card map-place plan-point" id="pointCard" role="group" aria-label={pointName(i)}>
          <div class="poi-head">
            <span class="poi-text"><span class="map-card-title">{pointName(i)}</span>{#if i > 0}<span class="t-data-small">How the leg here is drawn</span>{/if}</span>
            <button type="button" class="btn-icon" aria-label="Close" onclick={() => (selected = null)}><Icon name="x" size={18} /></button>
          </div>
          {#if i > 0}
            <div class="segmented full" role="radiogroup" aria-label="How the leg to this point is drawn">
              <button type="button" role="radio" id="legTrail" aria-checked={legs[i]!.mode === 'trail'} onclick={() => apply(setLegMode(legs, i, 'trail'))}>Trails</button>
              <button type="button" role="radio" id="legFree" aria-checked={legs[i]!.mode === 'free'} onclick={() => apply(setLegMode(legs, i, 'free'))}>Straight</button>
            </div>
          {/if}
          <button type="button" class="btn btn-muted" id="removePoint" onclick={removeSelected}><Icon name="trash" size={18} />Remove point</button>
        </div>
      {/if}
    </MapView>
  </div>

  {#if profile.length > 1}
    <ElevationChart {profile} units={app.settings.units} label="Elevation along the plan" compact onscrub={(d) => (scrubAt = d)} />
  {/if}

  <ActionBar>
    {#snippet summary()}
      <div class="plan-summary">
        <span class="t-stat" id="planDistance">{distanceValue(length, app.settings.units)} <span class="t-data-small">{distanceUnit(app.settings.units)}</span></span>
        <span class="t-data-small" id="planEstimate">
          {#if length > 0}
            {[hasHeights ? `+${elevationValue(climb.gain, app.settings.units)} ${elevationUnit(app.settings.units)}` : null, `${formatDurationWords(estimate)} ${type === 'run' ? 'run' : 'hike'}`, grade ? DIFFICULTY_WORDS[grade.level] : null].filter(Boolean).join(' · ')}
          {:else}
            Tap to start
          {/if}
        </span>
      </div>
    {/snippet}
    <button type="button" class="btn btn-primary" id="savePlan" disabled={coords.length < 2 || routing} onclick={askName}><Icon name="save" size={18} />Save</button>
  </ActionBar>
</div>

{#if toolsOpen}
  <Modal title="Plan tools" closeLabel="Close" onclose={() => (toolsOpen = false)}>
    <ul class="menu-list">
      <li>
        <button type="button" class="menu-row" id="closeLoop" disabled={legs.length < 2} onclick={() => tool(() => closeLoop(legs, mode))}>
          <Icon name="route" size={20} /><span class="menu-row-text">Close the loop<span class="t-hint pin-note">Back to the start, {mode === 'trail' ? 'along the trails' : 'straight'}</span></span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="outAndBack" disabled={legs.length < 2} onclick={() => tool(() => outAndBack(legs))}>
          <Icon name="cornerUpLeft" size={20} /><span class="menu-row-text">Out and back<span class="t-hint pin-note">Return the same way</span></span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="reversePlan" disabled={legs.length < 2} onclick={() => tool(() => reverseLegs(legs))}>
          <Icon name="arrowLeftRight" size={20} /><span class="menu-row-text">Reverse<span class="t-hint pin-note">The same line, the other way</span></span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="addPlanPin" onclick={() => { toolsOpen = false; selected = null; pinMode = true; }}>
          <Icon name="mapPin" size={20} /><span class="menu-row-text">Add a pin<span class="t-hint pin-note">Water, camp, a hazard: kept with the route</span></span>
        </button>
      </li>
      <li>
        <button type="button" class="menu-row is-danger" id="clearPlan" disabled={!legs.length} onclick={() => { toolsOpen = false; void clear(); }}>
          <Icon name="trash" size={20} /><span class="menu-row-text">Clear the plan</span>
        </button>
      </li>
    </ul>
  </Modal>
{/if}

{#if pinDraft}
  <Modal title="Add a pin" closeLabel="Close" onclose={() => (pinDraft = null)}>
    <div class="field">
      <span class="t-field-label" id="planPinKind">What’s here</span>
      <div class="kind-grid" role="radiogroup" aria-labelledby="planPinKind">
        {#each WAYPOINT_CATEGORIES as c (c)}
          <button type="button" class="kind-option dd-pressable" class:is-hazard={c === 'hazard'} role="radio" aria-checked={pinCategory === c} data-category={c} title={CATEGORY[c].text} onclick={() => (pinCategory = c)}>
            <Icon name={CATEGORY[c].icon} size={20} />
            <span>{CATEGORY[c].label}</span>
          </button>
        {/each}
      </div>
    </div>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="planPinName" type="text" maxlength="80" placeholder={CATEGORY[pinCategory].label} bind:value={pinName} />
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (pinDraft = null)}>Cancel</button>
      <button type="button" class="btn btn-primary" id="keepPlanPin" onclick={keepPin}>Add</button>
    </div>
  </Modal>
{/if}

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
