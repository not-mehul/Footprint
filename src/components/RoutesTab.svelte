<script lang="ts">
  // Routes to follow: planned here, imported from GPX, KML or GeoJSON, or
  // kept from an activity. The FAB offers planning one or importing a file.
  import { matchesQuery, searchKeys } from 'dusk-dawn';
  import { lineShape } from '../domain/geo';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDay } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { readImport } from '../state/actions';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import LineShape from './ui/LineShape.svelte';
  import Modal from './ui/Modal.svelte';

  let query = $state('');
  let picker = $state<HTMLInputElement>();
  const units = $derived(app.settings.units);
  const shown = $derived(app.routes.filter((r) => matchesQuery(query, r.name)));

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
    {#if shown.length === 0}
      <div class="empty-match"><p class="empty-text">Nothing matches “{query}”.</p></div>
    {/if}
    <ul class="row-list">
      {#each shown as r (r.id)}
        <li>
          <button type="button" class="list-row route-row dd-pressable" data-id={r.id} onclick={() => ui.open({ kind: 'route', id: r.id })}>
            <LineShape coords={shapes.get(r.id) ?? []} kind="route" />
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
