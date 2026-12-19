<script lang="ts">
  // What the map draws: topo or satellite under the lines, contour lines,
  // hill shading, 3D terrain, the places on it, and (on the Map tab) your
  // own routes and everywhere you've been. The same switches as in
  // Settings, a tap from the map.
  import { Switch } from 'dusk-dawn';
  import type { BaseMap } from '../domain/settings';
  import { app } from '../state/app.svelte';
  import Modal from './ui/Modal.svelte';

  let { onclose, mine = false }: { onclose: () => void; /** Offer the Map tab's own layers too. */ mine?: boolean } = $props();
  const saver = $derived(app.settings.batterySaver);
  const satellite = $derived(app.settings.baseMap === 'satellite');
  const BASES: { id: BaseMap; label: string }[] = [
    { id: 'topo', label: 'Topo' },
    { id: 'satellite', label: 'Satellite' },
  ];
</script>

<Modal title="Map layers" closeLabel="Close" {onclose}>
  <div class="layers-base">
    <span class="settings-row-text">
      <span class="settings-row-title">Base map</span>
      <span class="settings-row-hint">{satellite ? 'Sentinel-2 imagery, about 10 m a pixel: a wood, a crag, a clearing.' : 'The map’s own colours: wood, water, rock.'}</span>
    </span>
    <div class="segmented full" role="radiogroup" aria-label="Base map">
      {#each BASES as b (b.id)}
        <button type="button" role="radio" id={`base-${b.id}`} aria-checked={app.settings.baseMap === b.id} onclick={() => void app.set({ baseMap: b.id })}>{b.label}</button>
      {/each}
    </div>
  </div>
  <div class="switch-list">
    <Switch id="layerContours" label="Contour lines" hint="Closer together as you zoom in, down to every 10 m (20 ft)." checked={app.settings.contours} onchange={(v) => void app.set({ contours: v })} />
    <Switch
      id="layerHillshade"
      label="Hill shading"
      hint={saver ? 'Off while Battery Saver is on.' : satellite ? 'Not drawn over satellite, which has its own shadows.' : 'Light from the north-west, so slopes read at a glance.'}
      checked={app.settings.hillshade}
      onchange={(v) => void app.set({ hillshade: v })}
    />
    <Switch id="layerTerrain" label="3D terrain" hint={saver ? 'Off while Battery Saver is on.' : 'Tilt the map with two fingers to see the land rise.'} checked={app.settings.terrain3d} onchange={(v) => void app.set({ terrain3d: v })} />
    <Switch id="layerPois" label="Places" hint="Car parks, toilets, water, shelters, campsites and viewpoints, from zoom 13." checked={app.settings.mapPois} onchange={(v) => void app.set({ mapPois: v })} />
    {#if mine}
      <Switch id="layerRoutes" label="My routes" hint="Your saved routes, faintly. Tap one to open it." checked={app.settings.mapRoutes} onchange={(v) => void app.set({ mapRoutes: v })} />
      <Switch id="layerHeat" label="Where I’ve been" hint="Every activity you’ve recorded, as a heatmap." checked={app.settings.mapHeat} onchange={(v) => void app.set({ mapHeat: v })} />
    {/if}
  </div>
</Modal>
