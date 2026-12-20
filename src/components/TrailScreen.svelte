<script lang="ts">
  // A waymarked trail from Waymarked Trails, before it's kept: its line on
  // the map, distance and climb (heights from the terrain tiles), what
  // it's like, the forecast, and "Save to my routes", which makes it a
  // route like any other, to follow, download and edit.
  import { putRoute } from '../db/store';
  import { boundsOf, cumulativeDistances, pointAlong, simplify } from '../domain/geo';
  import type { Coord } from '../domain/model';
  import { lineClimb, estimateMs, recentRunSpeed } from '../domain/stats';
  import { highest } from '../domain/trail';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDurationWords } from '../domain/units';
  import { GROUP_WORDS, type TrailDetail } from '../domain/waymarked';
  import { elevations } from '../map/dem';
  import { empty, line, point } from '../map/geojson';
  import { OfflineError } from '../online/net';
  import { trailDetail, trailPage } from '../online/waymarked';
  import { makeRoute } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import ElevationChart from './ElevationChart.svelte';
  import MapView from './map/MapView.svelte';
  import TrailFacts from './TrailFacts.svelte';
  import WeatherCard from './WeatherCard.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  let { id }: { id: number } = $props();

  let trail = $state.raw<TrailDetail | null>(null);
  let coords = $state.raw<Coord[]>([]);
  let status = $state<'loading' | 'ready' | 'offline' | 'failed'>('loading');
  let saving = $state(false);

  $effect(() => {
    const abort = new AbortController();
    status = 'loading';
    trailDetail(id, abort.signal)
      .then(async (t) => {
        if (!t || t.coordinates.length < 2) {
          status = 'failed';
          return;
        }
        trail = t;
        // About 5 m is plenty for following; heights for each kept point from the terrain tiles.
        const line = simplify(t.coordinates, 5);
        coords = line;
        status = 'ready';
        const h = await elevations(line.map((c) => [c[0], c[1]]));
        if (abort.signal.aborted) return;
        if (h.some((v) => v !== null)) coords = line.map((c, i) => (h[i] !== null && h[i] !== undefined ? [c[0], c[1], Math.round(h[i]! * 10) / 10] : [c[0], c[1]]));
      })
      .catch((err: unknown) => {
        if (!abort.signal.aborted) status = err instanceof OfflineError ? 'offline' : 'failed';
      });
    return () => abort.abort();
  });

  const units = $derived(app.settings.units);
  const cum = $derived(cumulativeDistances(coords));
  const length = $derived(cum[cum.length - 1] ?? 0);
  const profile = $derived.by(() => {
    const out: [number, number][] = [];
    coords.forEach((c, i) => {
      if (c[2] !== undefined) out.push([cum[i]!, c[2]]);
    });
    return out;
  });
  const hasHeights = $derived(profile.length > 1);
  const climb = $derived(lineClimb(coords.map((c) => c[2])));
  const estimate = $derived(estimateMs(length, hasHeights ? climb.gain : 0, 'hike', recentRunSpeed(app.sessions)));
  const top = $derived(hasHeights ? highest(profile) : null);
  const topPlace = $derived.by(() => {
    if (!top) return null;
    const p = pointAlong(coords, cum, top.at);
    return p ? { lon: p.point[0], lat: p.point[1], elevation: top.height } : null;
  });
  const startPlace = $derived(coords[0] ? { lon: coords[0][0], lat: coords[0][1], elevation: coords[0][2] ?? null } : null);
  const saved = $derived(trail ? app.routes.find((r) => r.source === 'trail' && r.name === trail!.name) : undefined);

  let scrubAt = $state<number | null>(null);
  const cursor = $derived.by(() => {
    if (scrubAt === null || coords.length < 2) return empty();
    const p = pointAlong(coords, cum, scrubAt);
    return p ? point(p.point[0], p.point[1]) : empty();
  });

  async function save() {
    if (!trail || saving) return;
    if (saved) {
      ui.open({ kind: 'route', id: saved.id }, true);
      return;
    }
    saving = true;
    try {
      const route = makeRoute(trail.name, 'trail', coords);
      if (!route) return;
      await putRoute(route);
      await app.refresh();
      ui.open({ kind: 'route', id: route.id }, true);
      ui.notify(`Saved “${route.name}” to your routes.`, 'success');
    } finally {
      saving = false;
    }
  }
</script>

<ScreenHeader title={trail?.name ?? 'Trail'} onback={() => ui.close()} />

{#if status === 'ready' && trail}
  <main class="summary">
    <div class="summary-side">
      <div class="summary-map">
        <MapView drawIn label="Map of {trail.name}" overlays={{ route: line(coords), cursor }} fit={boundsOf(coords)} still />
      </div>
    </div>
    <div class="summary-body stack">
      <p class="t-body-small trail-kind">{[GROUP_WORDS[trail.group], trail.itinerary, trail.operator].filter(Boolean).join(' · ')}</p>
      {#if trail.note}<p class="t-body-small">{trail.note}</p>{/if}
      <StatGrid columns={2} label="Figures">
        <StatTile label="Distance" unit={distanceUnit(units)} value={distanceValue(length, units)} />
        <StatTile label="Hike time" value={formatDurationWords(estimate)} />
        <StatTile label="Climb" unit={elevationUnit(units)} value={hasHeights ? `+${elevationValue(climb.gain, units)}` : '…'} />
        <StatTile label="Descent" unit={elevationUnit(units)} value={hasHeights ? `−${elevationValue(climb.loss, units)}` : '…'} />
      </StatGrid>

      {#if hasHeights}
        <h2 class="t-section-label section-label">Elevation</h2>
        <div class="panel chart-panel"><ElevationChart {profile} {units} label="Elevation along the trail" onscrub={(d) => (scrubAt = d)} /></div>
      {/if}

      <h2 class="t-section-label section-label">About it</h2>
      <TrailFacts {coords} {profile} distanceM={length} climbM={climb.gain} {units} />

      {#if startPlace}
        <h2 class="t-section-label section-label">Weather</h2>
        <WeatherCard start={startPlace} top={topPlace} />
      {/if}

      <p class="t-hint">
        From <a href={trailPage(trail.id)} target="_blank" rel="noopener noreferrer">Waymarked Trails</a>, © OpenStreetMap contributors. Mapped by volunteers: the signs on the ground have the last word.
        {#if trail.url}<a href={trail.url} target="_blank" rel="noopener noreferrer">The trail’s own site</a>.{/if}
      </p>

      <ActionBar>
        <button type="button" class="btn btn-primary" id="saveTrail" disabled={saving} onclick={save}>
          <Icon name={saved ? 'check' : 'save'} size={18} />{saved ? 'Saved · Open' : 'Save to my routes'}
        </button>
      </ActionBar>
    </div>
  </main>
{:else if status === 'loading'}
  <p class="t-hint trail-state">Fetching the trail from Waymarked Trails…</p>
{:else}
  <div class="empty-state">
    <Icon name="cloudOff" />
    <p class="empty-title">{status === 'offline' ? 'No signal' : 'Couldn’t load this trail'}</p>
    <p class="t-body-small">{status === 'offline' ? 'Trails come from Waymarked Trails online. Try again with a signal.' : 'Waymarked Trails didn’t send a line for it. Try again in a moment.'}</p>
  </div>
{/if}
