<script lang="ts">
  // A GPX, KML or GeoJSON file, read and shown before anything is kept:
  // its line on the map, how long and how many pins; then kept as a route
  // to follow, or, when it carries times, as an activity of its own.
  import { boundsOf, lineLength } from '../domain/geo';
  import type { ActivityType } from '../domain/model';
  import { joinLines } from '../domain/formats';
  import { formatDistance } from '../domain/units';
  import { lines as toLines } from '../map/geojson';
  import { importHasTimes, keepImport, parseImport } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import MapView from './map/MapView.svelte';
  import Icon from './ui/Icon.svelte';
  import Sheet from './ui/Sheet.svelte';

  let { file }: { file: { name: string; text: string } } = $props();

  const parsed = $derived(parseImport(file));
  const result = $derived(typeof parsed === 'string' ? null : parsed);
  const timed = $derived(!!result && importHasTimes(result));
  const coords = $derived(result ? joinLines(result.lines) : []);
  const length = $derived(lineLength(coords));
  const fit = $derived(boundsOf([...coords.map((c) => [c[0], c[1]] as [number, number]), ...(result?.waypoints.map((w) => [w.longitude, w.latitude] as [number, number]) ?? [])]));
  const pins = $derived(result?.waypoints.map((w, i) => ({ id: String(i), lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })) ?? []);

  let as = $state<'route' | 'activity'>('route');
  let type = $state<ActivityType>('hike');
  let name = $state('');
  let saving = $state(false);

  $effect(() => {
    if (typeof parsed === 'string') {
      ui.notify(parsed, 'error');
      ui.importing = null;
    }
  });

  function close() {
    ui.importing = null;
  }

  async function keep() {
    if (!result || saving) return;
    saving = true;
    try {
      const id = await keepImport(result, as, name.trim() || result.name, type);
      close();
      if (as === 'route') {
        if (id) {
          ui.go('routes');
          ui.open({ kind: 'route', id });
        } else ui.notify(`Kept ${result.waypoints.length} ${result.waypoints.length === 1 ? 'pin' : 'pins'} on the map.`, 'success');
      } else if (id) {
        ui.go('activities');
        ui.open({ kind: 'activity', id });
      } else ui.notify('That track has too few timed points to make an activity.', 'error');
    } catch (err) {
      console.error('Import failed', err);
      ui.notify('Couldn’t keep that file. Nothing was changed.', 'error');
    } finally {
      saving = false;
    }
  }
</script>

{#if result}
  <Sheet title="Import {result.format === 'geojson' ? 'GeoJSON' : result.format.toUpperCase()}" onclose={close}>
    <div class="import-map">
      <MapView label="Map of {result.name}" overlays={{ route: toLines(result.lines.map((l) => l.coordinates.map((c) => [c[0], c[1]] as [number, number]))) }} {pins} {fit} still />
    </div>
    <p class="t-body-small import-summary">
      {#if coords.length >= 2}{formatDistance(length, app.settings.units)}{:else}No line{/if}
      · {result.waypoints.length} {result.waypoints.length === 1 ? 'pin' : 'pins'}{timed ? ' · with times' : ''}
    </p>

    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="importName" type="text" maxlength="120" placeholder={result.name} bind:value={name} />
    </label>

    {#if timed && coords.length >= 2}
      <div class="field">
      <span class="t-field-label" id="importAsLabel">Keep it as</span>
      <div class="choice-grid" role="group" aria-labelledby="importAsLabel">
        <button type="button" class="choice-card" aria-pressed={as === 'route'} onclick={() => (as = 'route')}>
          <Icon name="route" size={20} />
          <span class="choice-card-title">A route</span>
          <span class="choice-card-text">To follow, with alerts when you stray.</span>
        </button>
        <button type="button" class="choice-card" aria-pressed={as === 'activity'} onclick={() => (as = 'activity')}>
          <Icon name="footprints" size={20} />
          <span class="choice-card-title">An activity</span>
          <span class="choice-card-text">Something done, with its time, pace and splits.</span>
        </button>
      </div>
      </div>
      {#if as === 'activity'}
        <div class="segmented full" role="radiogroup" aria-label="Activity">
          <button type="button" role="radio" aria-checked={type === 'run'} onclick={() => (type = 'run')}>Run</button>
          <button type="button" role="radio" aria-checked={type === 'hike'} onclick={() => (type = 'hike')}>Hike</button>
        </div>
      {/if}
    {/if}

    {#snippet footer()}
      <div class="btn-row">
        <button type="button" class="btn btn-muted" onclick={close}>Cancel</button>
        <button type="button" class="btn btn-primary" id="keepImport" disabled={saving} onclick={keep}>Keep</button>
      </div>
    {/snippet}
  </Sheet>
{/if}
