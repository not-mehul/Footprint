<script lang="ts">
  // What the map draws: contour lines, hill shading, 3D terrain. The same
  // switches as in Settings, a tap from the map.
  import { Switch } from 'dusk-dawn';
  import { app } from '../state/app.svelte';
  import Modal from './ui/Modal.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const saver = $derived(app.settings.batterySaver);
</script>

<Modal title="Map layers" closeLabel="Close" {onclose}>
  <div class="switch-list">
    <Switch id="layerContours" label="Contour lines" hint="Closer together as you zoom in, down to every 10 m (20 ft)." checked={app.settings.contours} onchange={(v) => void app.set({ contours: v })} />
    <Switch id="layerHillshade" label="Hill shading" hint={saver ? 'Off while Battery Saver is on.' : 'Light from the north-west, so slopes read at a glance.'} checked={app.settings.hillshade} onchange={(v) => void app.set({ hillshade: v })} />
    <Switch id="layerTerrain" label="3D terrain" hint={saver ? 'Off while Battery Saver is on.' : 'Tilt the map with two fingers to see the land rise.'} checked={app.settings.terrain3d} onchange={(v) => void app.set({ terrain3d: v })} />
  </div>
</Modal>
