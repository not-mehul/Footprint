<script lang="ts">
  // The Map section: the topo map where it was left, the pins kept on it,
  // "where am I", and the Quick Start FAB. A tap starts the last profile
  // at once; holding it offers Run, Hike or following a route.
  import { boundsOf, distance, type Bounds } from '../domain/geo';
  import { shortDistance } from '../domain/units';
  import { empty, line, lines, point, type FC } from '../map/geojson';
  import { heatPoints } from '../map/heat';
  import { POIS, poiKind, poiLabel } from '../map/pois';
  import { currentPosition, ensureLocation, locationState } from '../platform/tracker';
  import { app } from '../state/app.svelte';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import MapView, { type MapHit, type MapMove } from './map/MapView.svelte';
  import LayersModal from './LayersModal.svelte';
  import LocationSheet from './LocationSheet.svelte';
  import StartFab from './StartFab.svelte';
  import Icon from './ui/Icon.svelte';

  let here = $state.raw<{ lon: number; lat: number; accuracy: number } | null>(null);
  let following = $state(false);
  let locating = $state(false);
  let layersOpen = $state(false);
  // A view zoomed out past countries isn't worth coming back to.
  const remembered = app.settings.lastView && app.settings.lastView.zoom >= 5 ? app.settings.lastView : null;
  const center = remembered?.center ?? null;

  const pins = $derived(app.pins.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })));
  const live = $derived(recorder.active && recorder.last ? recorder.last : null);
  const position = $derived(live ? { lon: live.longitude, lat: live.latitude, accuracy: live.accuracyMeters } : here);
  // Your own routes, faintly (not the one being followed, which is drawn in full).
  const saved = $derived<FC>(
    app.settings.mapRoutes
      ? {
          type: 'FeatureCollection',
          features: app.routes
            .filter((r) => r.id !== recorder.route?.id && r.coordinates.length >= 2)
            .map((r) => ({ type: 'Feature', properties: { id: r.id, name: r.name }, geometry: { type: 'LineString', coordinates: r.coordinates.map((c) => [c[0], c[1]]) } })),
        }
      : empty(),
  );
  let heat = $state.raw<FC>(empty());
  $effect(() => {
    const sessions = app.sessions;
    if (!app.settings.mapHeat) {
      heat = empty();
      return;
    }
    let gone = false;
    void heatPoints(sessions).then((fc) => {
      if (!gone) heat = fc;
    });
    return () => {
      gone = true;
    };
  });
  const overlays = $derived({
    saved,
    heat,
    track: recorder.active ? lines(recorder.track) : empty(),
    route: recorder.route ? line(recorder.route.coordinates) : empty(),
    position: position ? point(position.lon, position.lat, { accuracy: position.accuracy }) : empty(),
  });

  // With nowhere remembered, open on the newest route, if there is one.
  const fit: Bounds | null = !center && app.routes[0] ? boundsOf(app.routes[0].coordinates) : null;

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  function moved(view: MapMove) {
    clearTimeout(saveTimer);
    if (view.zoom < 5) return;
    saveTimer = setTimeout(() => void app.set({ lastView: { center: view.center, zoom: Math.round(view.zoom * 10) / 10 } }), 800);
  }

  // A first run, with nowhere remembered and no route to show: find the
  // walker once if location is already allowed, rather than open on the
  // whole world; otherwise offer to.
  let welcome = $state(false);
  if (!center && !fit) {
    void locationState().then((state) => {
      if (state === 'granted') void locate(true);
      else welcome = true;
    });
  }

  async function locate(quiet = false) {
    if (locating) return;
    locating = true;
    try {
      const allowed = await ensureLocation();
      if (allowed !== 'granted') {
        if (!quiet) ui.notify('Footprint needs your location to show where you are.', 'info');
        return;
      }
      const pos = await currentPosition();
      if (!pos) {
        if (!quiet) ui.notify('Couldn’t find your position. Try again under open sky.', 'info');
        return;
      }
      here = { lon: pos.coords.longitude, lat: pos.coords.latitude, accuracy: pos.coords.accuracy };
      following = true;
      welcome = false;
    } finally {
      locating = false;
    }
  }

  // Dropping a pin: a cross shows the middle of the map, the map moves under
  // it, and "Drop here" opens the pin's sheet.
  let placing = $state(false);
  function dropPin(m: MapMove | null) {
    placing = false;
    const at = m?.center ?? (position ? [position.lon, position.lat] : null);
    if (!at) return;
    ui.waypointDraft = { sessionId: null, routeId: null, latitude: at[1], longitude: at[0], elevationMeters: null };
  }

  let view = $state.raw<MapMove | null>(null);

  // A place tapped on the map: its card, with "Pin it". The position dot: where you are, in every grid.
  let place = $state.raw<{ subclass: string; name: string; at: [number, number] } | null>(null);
  let locationOpen = $state(false);
  const placeKind = $derived(place ? poiKind(place.subclass) : null);
  const placeAway = $derived(place && position ? distance(position.lat, position.lon, place.at[1], place.at[0]) : null);

  function featureClick(hit: MapHit) {
    if (placing) return;
    if (hit.layer === 'position') {
      place = null;
      locationOpen = true;
    } else if (hit.layer === 'poi') {
      const p = hit.properties;
      place = { subclass: String(p.subclass ?? ''), name: String(p['name:en'] ?? p.name_en ?? p.name ?? ''), at: hit.at };
    } else if (hit.layer === 'saved-line' && typeof hit.properties.id === 'string') {
      ui.open({ kind: 'route', id: hit.properties.id });
    }
  }

  function pinPlace() {
    if (!place) return;
    const kind = placeKind;
    ui.waypointDraft = { sessionId: null, routeId: null, latitude: place.at[1], longitude: place.at[0], elevationMeters: null, name: place.name || poiLabel(place.subclass), ...(kind ? { category: POIS[kind].pin } : {}) };
    place = null;
  }

  function openPin(id: string) {
    const w = app.pins.find((p) => p.id === id);
    if (w) ui.waypointDraft = { id: w.id, sessionId: null, routeId: null, latitude: w.latitude, longitude: w.longitude, elevationMeters: w.elevationMeters };
  }

</script>

<div class="map-tab" id="view-map" role="tabpanel" aria-labelledby="tab-map">
  <MapView
    emptyNotice={!placing && !welcome}
    ends={recorder.active ? 'start' : 'none'}
    label="Map"
    {overlays}
    {pins}
    {fit}
    {center}
    zoom={remembered?.zoom ?? 12}
    follow={following && position ? [position.lon, position.lat] : null}
    onmove={(v) => {
      view = v;
      moved(v);
    }}
    onuserpan={() => (following = false)}
    onpinclick={openPin}
    clickLayers={['position', 'poi', 'saved-line']}
    onfeatureclick={featureClick}
    onmapclick={() => (place = null)}
  >
    <div class="map-controls">
      <button type="button" class="btn-icon map-control" id="findTrail" aria-label="Find a trail" title="Find a trail" onclick={() => ui.open({ kind: 'discover' })}><Icon name="search" size={20} /></button>
      <button type="button" class="btn-icon map-control" aria-label="Map layers" title="Map layers" onclick={() => (layersOpen = true)}><Icon name="layers" size={20} /></button>
      <button type="button" class="btn-icon map-control" class:is-on={placing} aria-pressed={placing} id="placePin" aria-label="Drop a pin" title="Drop a pin" onclick={() => (placing = !placing)}><Icon name="mapPin" size={20} /></button>
      <button type="button" class="btn-icon map-control" class:is-on={following} aria-pressed={following} aria-label="Show where I am" title="Where am I" disabled={locating} onclick={() => void locate()}>
        <Icon name="locateFixed" size={20} />
      </button>
    </div>
    {#if placing}
      <span class="map-crosshair" aria-hidden="true"><Icon name="plus" size={22} /></span>
      <div class="map-card map-place" role="group" aria-label="Drop a pin">
        <p class="t-body-small">Move the map until the cross is on the spot.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-muted" onclick={() => (placing = false)}>Cancel</button>
          <button type="button" class="btn btn-primary" id="dropHere" onclick={() => dropPin(view)}>Drop here</button>
        </div>
      </div>
    {:else if place}
      <div class="map-card map-place map-poi" id="poiCard" role="group" aria-label={poiLabel(place.subclass)}>
        <div class="poi-head">
          <span class="poi-icon"><Icon name={placeKind ? POIS[placeKind].icon : 'mapPin'} size={20} /></span>
          <span class="poi-text">
            <span class="map-card-title">{place.name || poiLabel(place.subclass)}</span>
            <span class="t-data-small">{[place.name ? poiLabel(place.subclass) : null, placeAway !== null ? `${shortDistance(placeAway, app.settings.units)} away` : null].filter(Boolean).join(' · ')}</span>
          </span>
          <button type="button" class="btn-icon" aria-label="Close" onclick={() => (place = null)}><Icon name="x" size={18} /></button>
        </div>
        <button type="button" class="btn btn-secondary" id="pinPlace" onclick={pinPlace}><Icon name="mapPin" size={18} />Pin it</button>
      </div>
    {:else if welcome}
      <div class="map-card map-welcome" id="mapWelcome">
        <Icon name="locateFixed" size={24} />
        <p class="map-card-title">Where are you?</p>
        <p class="t-body-small">The map opens where you are, ready to record.</p>
        <button type="button" class="btn btn-secondary" id="showMe" disabled={locating} onclick={() => void locate()}>Show where I am</button>
      </div>
    {/if}
  </MapView>
</div>

<StartFab />

{#if layersOpen}<LayersModal mine onclose={() => (layersOpen = false)} />{/if}
{#if locationOpen && position}<LocationSheet lat={position.lat} lon={position.lon} accuracy={position.accuracy} elevation={live?.altitudeMeters ?? null} onclose={() => (locationOpen = false)} />{/if}
