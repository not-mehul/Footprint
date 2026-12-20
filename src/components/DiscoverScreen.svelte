<script lang="ts">
  // Find a trail: search for a place (on the phone, from GeoNames; online
  // too, through Photon, if allowed), move the map there, and see the
  // waymarked trails in view, from Waymarked Trails, if allowed. Tapping
  // one opens it, to look at and keep.
  import { searchKeys } from 'dusk-dawn';
  import type { Bounds } from '../domain/geo';
  import { GROUP_WORDS, type TrailSummary } from '../domain/waymarked';
  import { OfflineError } from '../online/net';
  import { searchPhoton, type FoundPlace } from '../online/photon';
  import { trailsIn, trailsNamed } from '../online/waymarked';
  import { currentPosition, ensureLocation, locationState } from '../platform/tracker';
  import { app } from '../state/app.svelte';
  import { searchPlaces, warmPlaces, type OfflinePlace } from '../state/places';
  import { ui } from '../state/ui.svelte';
  import MapView, { type MapMove } from './map/MapView.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';

  warmPlaces();

  const allowed = $derived(app.settings.onlineDiscovery);
  let query = $state('');
  let places = $state.raw<(OfflinePlace | FoundPlace)[]>([]);
  let named = $state.raw<TrailSummary[]>([]);
  let searching = $state(false);
  let searchNote = $state('');

  // Typing: places on the phone at once; online places and trails by name a moment later.
  $effect(() => {
    const q = query.trim();
    if (q.length < 2) {
      places = [];
      named = [];
      searchNote = '';
      return;
    }
    const abort = new AbortController();
    searching = true;
    const t = setTimeout(async () => {
      const local = await searchPlaces(q, 8, view?.center ?? null).catch(() => []);
      if (abort.signal.aborted) return;
      places = local;
      named = [];
      searchNote = '';
      if (allowed) {
        const [online, trails] = await Promise.allSettled([searchPhoton(q, abort.signal), trailsNamed(q, abort.signal)]);
        if (abort.signal.aborted) return;
        if (online.status === 'fulfilled') {
          // Online places not already found on the phone (same name within a few km).
          const extra = online.value.filter((o) => !local.some((l) => l.name === o.name && Math.abs(l.lat - o.lat) < 0.05 && Math.abs(l.lon - o.lon) < 0.05));
          places = [...local, ...extra].slice(0, 12);
        } else if (online.reason instanceof OfflineError) searchNote = 'No signal: places from the phone only.';
        if (trails.status === 'fulfilled') named = trails.value.slice(0, 8);
      }
      searching = false;
    }, 250);
    return () => {
      abort.abort();
      clearTimeout(t);
      searching = false;
    };
  });

  // The map, where it was left, or wherever a place was chosen.
  const start = app.settings.lastView;
  let fit = $state.raw<Bounds | null>(null);
  let view = $state.raw<MapMove | null>(null);

  /** Around where you are: on opening, if location is allowed and nowhere close was left; or when asked. */
  async function nearMe(ask = false) {
    if (ask ? (await ensureLocation()) !== 'granted' : (await locationState()) !== 'granted') return;
    const pos = await currentPosition();
    if (!pos) {
      if (ask) ui.notify('Couldn’t find your position. Try again under open sky.', 'info');
      return;
    }
    const { latitude: lat, longitude: lon } = pos.coords;
    fit = [lon - 0.13, lat - 0.08, lon + 0.13, lat + 0.08];
  }
  if (!start || start.zoom < 9) void nearMe();

  function goTo(p: OfflinePlace | FoundPlace) {
    const extent = 'extent' in p ? p.extent : null;
    // A mountain or a lake: a few km round it; a town or region: a bit more.
    const r = p.kind === 'mountain' || p.kind === 'peak' || p.kind === 'water' ? 0.04 : 0.08;
    fit = extent ?? [p.lon - r * 1.6, p.lat - r, p.lon + r * 1.6, p.lat + r];
    query = '';
  }

  // Trails in view, asked for a moment after the map settles.
  let trails = $state.raw<TrailSummary[]>([]);
  let trailState = $state<'idle' | 'loading' | 'ready' | 'offline' | 'failed' | 'zoom'>('idle');
  $effect(() => {
    const v = view;
    if (!allowed || !v) return;
    if (v.zoom < 9) {
      trailState = 'zoom';
      trails = [];
      return;
    }
    const abort = new AbortController();
    const t = setTimeout(() => {
      trailState = 'loading';
      trailsIn(v.bounds, abort.signal)
        .then((list) => {
          trails = list;
          trailState = 'ready';
        })
        .catch((err: unknown) => {
          if (abort.signal.aborted) return;
          trailState = err instanceof OfflineError ? 'offline' : 'failed';
        });
    }, 600);
    return () => {
      abort.abort();
      clearTimeout(t);
    };
  });

  const openTrail = (id: number) => ui.open({ kind: 'trail', id });
</script>

<ScreenHeader title="Find a trail" onback={() => ui.close()} />

<main class="discover stack">
  <label class="search-field">
    <Icon name="search" />
    <input class="input" type="search" id="placeSearch" placeholder="A place, a hill, a lake" aria-label="Search places" autocomplete="off" bind:value={query} use:searchKeys={{ onclear: () => (query = '') }} />
  </label>

  {#if query.trim().length >= 2}
    <div class="discover-results" id="placeResults" aria-live="polite">
      {#if places.length}
        <h2 class="t-section-label section-label">Places</h2>
        <ul class="menu-list panel">
          {#each places as p, i (`${p.name}-${p.lat}-${p.lon}-${i}`)}
            <li>
              <button type="button" class="menu-row" onclick={() => goTo(p)}>
                <Icon name={p.kind === 'mountain' || p.kind === 'peak' ? 'mountain' : 'mapPin'} size={20} />
                <span class="menu-row-text">{p.name}<span class="t-hint pin-note">{p.where}</span></span>
              </button>
            </li>
          {/each}
        </ul>
      {:else if !searching}
        <p class="t-hint">{allowed ? 'Nothing found by that name.' : 'Nothing by that name in the places on the phone. Turn on online search below to look further.'}</p>
      {/if}
      {#if named.length}
        <h2 class="t-section-label section-label">Trails by that name</h2>
        <ul class="menu-list panel">
          {#each named as t (t.id)}
            <li>
              <button type="button" class="menu-row" onclick={() => openTrail(t.id)}>
                <Icon name="signpost" size={20} />
                <span class="menu-row-text">{t.name}<span class="t-hint pin-note">{[GROUP_WORDS[t.group], t.itinerary].filter(Boolean).join(' · ')}</span></span>
                <Icon name="chevronRight" size={18} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if searchNote}<p class="t-hint">{searchNote}</p>{/if}
    </div>
  {/if}

  <div class="discover-map" class:is-hidden={query.trim().length >= 2}>
    <MapView label="Map. Move it to find trails." center={start?.center ?? null} zoom={start?.zoom ?? 11} {fit} onmove={(v) => (view = v)} />
  </div>

  {#if query.trim().length < 2}
    <h2 class="t-section-label section-label">Trails here</h2>
    {#if !allowed}
      <div class="panel discover-optin" id="discoverOptIn">
        <p class="t-body-small">
          Waymarked trails come from <strong>Waymarked Trails</strong>, which maps the signed routes in OpenStreetMap. Footprint sends it the map area on screen, and place searches go to <strong>Photon</strong> as the words you type. Nothing else, and never where you are.
        </p>
        <button type="button" class="btn btn-secondary" id="allowDiscovery" onclick={() => void app.set({ onlineDiscovery: true })}>Turn on online search</button>
        <p class="t-hint">Places on the phone work without it. You can turn it off in Settings.</p>
      </div>
    {:else if trailState === 'zoom'}
      <div class="discover-zoom">
        <p class="t-hint">Zoom in on an area, or search for a place, to see its trails.</p>
        <button type="button" class="btn btn-secondary" id="nearMe" onclick={() => void nearMe(true)}><Icon name="locateFixed" size={18} />Near me</button>
      </div>
    {:else if trailState === 'offline'}
      <p class="t-hint">No signal, so no trails list. Routes you’ve saved still work.</p>
    {:else if trailState === 'failed'}
      <p class="t-hint">Waymarked Trails didn’t answer. Try again in a moment.</p>
    {:else if trailState === 'ready' && trails.length === 0}
      <p class="t-hint">No waymarked trails mapped in view. Try zooming out, or plan your own.</p>
    {:else if trails.length}
      <ul class="menu-list panel dd-stagger" id="trailList">
        {#each trails as t (t.id)}
          <li>
            <button type="button" class="menu-row" onclick={() => openTrail(t.id)}>
              <Icon name="signpost" size={20} />
              <span class="menu-row-text">{t.name}<span class="t-hint pin-note">{[GROUP_WORDS[t.group], t.itinerary].filter(Boolean).join(' · ')}</span></span>
              <Icon name="chevronRight" size={18} />
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="t-hint">Looking for trails…</p>
    {/if}
    <p class="t-hint discover-credit">Trails: Waymarked Trails, © OpenStreetMap contributors. Places: GeoNames (CC BY 4.0){allowed ? ' and Photon' : ''}.</p>
  {/if}
</main>
