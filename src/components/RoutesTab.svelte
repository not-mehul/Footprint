<script lang="ts">
  // Routes to follow: planned here, imported from GPX, KML or GeoJSON, or
  // kept from an activity. The FAB offers planning one or importing a file.
  import { arrival } from '../state/motion.svelte';
  import { matchesQuery, searchKeys } from 'dusk-dawn';
  import { lineShape } from '../domain/geo';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDay } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { readImport } from '../state/actions';
  import { FAVOURITE_LIST, WANT_LIST } from '../domain/model';
  import { makeList, removeList, renameList } from '../state/record';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import LineShape from './ui/LineShape.svelte';
  import Modal from './ui/Modal.svelte';

  let query = $state('');
  let picker = $state<HTMLInputElement>();
  const units = $derived(app.settings.units);
  const filter = $derived(app.settings.routeFilter === 'all' || app.settings.routeFilter === WANT_LIST || app.settings.routeFilter === FAVOURITE_LIST || app.lists.some((l) => l.id === app.settings.routeFilter) ? app.settings.routeFilter : 'all');
  const shown = $derived(app.routes.filter((r) => (filter === 'all' || r.lists?.includes(filter)) && matchesQuery(query, r.name)));
  const FILTERS = $derived([
    { id: 'all', label: 'All' },
    { id: WANT_LIST, label: 'Want to go' },
    { id: FAVOURITE_LIST, label: 'Favourites' },
    ...app.lists.map((l) => ({ id: l.id, label: l.name })),
  ]);
  // The lists row once there's something to sort: a few routes, or any in a list.
  const showLists = $derived(app.routes.length >= 3 || app.lists.length > 0 || app.routes.some((r) => r.lists?.length));
  const custom = $derived(app.lists.find((l) => l.id === filter) ?? null);
  let renamingList = $state(false);
  let listName = $state('');
  let makingList = $state(false);

  const SOURCE: Record<string, string> = { gpx: 'GPX file', kml: 'KML file', geojson: 'GeoJSON file', planned: 'Planned', activity: 'From an activity', trail: 'Waymarked trail' };
  const SOURCE_ICON = { gpx: 'file', kml: 'file', geojson: 'file', planned: 'spline', activity: 'footprints', trail: 'signpost' } as const;
  // A route's thumbnail is its own line, thinned; kept per route while the list is open.
  const shapes = $derived(new Map(app.routes.map((r) => [r.id, lineShape(r.coordinates)])));

  function plan() {
    ui.routeChoices = false;
    ui.open({ kind: 'planner' });
  }

  function discover() {
    ui.routeChoices = false;
    ui.open({ kind: 'discover' });
  }

  function pickFile() {
    ui.routeChoices = false;
    picker?.click();
  }

  async function picked(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      ui.notify('That file is too large to import (over 40 MB).', 'error');
      return;
    }
    await readImport({ name: file.name, text: await file.text() });
  }
  // The list settles in, and each line traces itself, the first time it's shown.
  const arrive = arrival('routes');
</script>

<div id="view-routes" role="tabpanel" aria-labelledby="tab-routes">
  {#if app.routes.length === 0}
    <div class="empty-state" id="routesEmpty">
      <Icon name="route" />
      <p class="empty-title">No routes yet</p>
      <p class="empty-text">Plan one on the map, or bring a GPX or KML file. Follow it and Footprint tells you when you stray.</p>
      <button type="button" class="btn btn-secondary" onclick={() => (ui.routeChoices = true)}>Add a route</button>
    </div>
  {:else}
    {#if app.routes.length > 6}
      <label class="search-field list-tools">
        <Icon name="search" />
        <input class="input" type="search" placeholder="Search routes" aria-label="Search routes" bind:value={query} use:searchKeys={{ onclear: () => (query = '') }} />
      </label>
    {/if}
    {#if showLists}
    <div class="chip-row route-filters" role="radiogroup" aria-label="Lists">
      {#each FILTERS as f (f.id)}
        <button type="button" class="chip" role="radio" aria-checked={filter === f.id} data-list={f.id} onclick={() => void app.set({ routeFilter: f.id })}>{f.label}</button>
      {/each}
      <button type="button" class="chip chip-tag" id="newList" onclick={() => { listName = ''; makingList = true; }}><Icon name="plus" size={16} />New list</button>
    </div>
    {/if}
    {#if custom}
      <div class="btn-row list-actions">
        <button type="button" class="btn btn-muted" id="renameList" onclick={() => { listName = custom.name; renamingList = true; }}><Icon name="pencil" size={16} />Rename list</button>
        <button type="button" class="btn btn-muted" id="deleteList" onclick={() => void removeList(custom)}><Icon name="trash" size={16} />Delete list</button>
      </div>
    {/if}
    {#if shown.length === 0}
      {#if query}
        <div class="empty-match"><p class="empty-text">Nothing matches “{query}”.</p></div>
      {:else}
        <div class="empty-match" id="listEmpty"><p class="empty-text">{filter === WANT_LIST ? 'Nothing you want to go on yet. Add a route from its page, under Lists.' : filter === FAVOURITE_LIST ? 'No favourites yet. Mark a route with the heart on its page.' : 'Nothing in this list yet. Add routes from their page, under Lists.'}</p></div>
      {/if}
    {/if}
    <ul class="row-list" class:dd-stagger={arrive.on}>
      {#each shown as r (r.id)}
        <li>
          <button type="button" class="list-row route-row dd-pressable" data-id={r.id} onclick={() => ui.open({ kind: 'route', id: r.id })}>
            <LineShape coords={shapes.get(r.id) ?? []} kind="route" trace={arrive.on} />
            <span class="row-text">
              <span class="row-title">{r.name}</span>
              <span class="row-meta row-date t-data-small">{formatDay(r.createdAt)}</span>
              <span class="row-meta row-detail t-data-small">
                <Icon name={SOURCE_ICON[r.source]} size={13} />{SOURCE[r.source]}{r.elevationGainMeters >= 1 ? ` · +${elevationValue(r.elevationGainMeters, units)} ${elevationUnit(units)}` : ''}
              </span>
            </span>
            <span class="row-figure"><span class="t-data">{distanceValue(r.distanceMeters, units)}</span> <span class="t-data-small">{distanceUnit(units)}</span></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<input bind:this={picker} type="file" class="visually-hidden" id="routeFile" aria-label="Route file to import" accept=".gpx,.kml,.geojson,.json,application/gpx+xml,application/vnd.google-earth.kml+xml,application/geo+json" tabindex="-1" onchange={(e) => void picked(e.currentTarget)} />

<button type="button" class="fab" id="addRoute" aria-label="Add a route" title="Add a route" onclick={() => (ui.routeChoices = true)}>
  <Icon name="plus" size={22} />
</button>

{#if makingList || renamingList}
  <Modal title={renamingList ? 'Rename list' : 'New list'} closeLabel="Close" onclose={() => (makingList = renamingList = false)}>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="listName" type="text" maxlength="60" placeholder="Lake District, June" bind:value={listName} />
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (makingList = renamingList = false)}>Cancel</button>
      <button
        type="button"
        class="btn btn-primary"
        id="saveList"
        disabled={!listName.trim()}
        onclick={() =>
          void (async () => {
            if (renamingList && custom) await renameList(custom, listName);
            else {
              const l = await makeList(listName);
              if (l) await app.set({ routeFilter: l.id });
            }
            makingList = renamingList = false;
          })()}>{renamingList ? 'Save' : 'Make it'}</button>
    </div>
  </Modal>
{/if}

{#if ui.routeChoices}
  <Modal title="Add a route" closeLabel="Close" onclose={() => (ui.routeChoices = false)}>
    <div class="choice-grid">
      <button type="button" class="choice-card" id="chooseDiscover" onclick={discover}>
        <Icon name="search" size={20} />
        <span class="choice-card-title">Find a trail</span>
        <span class="choice-card-text">Search places, and the waymarked trails around them.</span>
      </button>
      <button type="button" class="choice-card" id="choosePlan" onclick={plan}>
        <Icon name="spline" size={20} />
        <span class="choice-card-title">Plan on the map</span>
        <span class="choice-card-text">Tap points; the line follows the trails, or goes straight.</span>
      </button>
      <button type="button" class="choice-card" id="chooseImport" onclick={pickFile}>
        <Icon name="file" size={20} />
        <span class="choice-card-title">Import a file</span>
        <span class="choice-card-text">GPX, KML or GeoJSON, with its waypoints.</span>
      </button>
    </div>
  </Modal>
{/if}
