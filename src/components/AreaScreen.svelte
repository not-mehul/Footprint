<script lang="ts">
  // Downloading an area: frame it on the map, see how big it is, name it,
  // and download. The frame is the map's view less a margin, so what is
  // inside it is what is kept, from overview down to street level.
  import { newId } from '../domain/model';
  import type { Bounds } from '../domain/geo';
  import { formatBytes } from '../domain/units';
  import { MAX_DOWNLOAD_TILES } from '../domain/tiles';
  import { online } from '../map/tilecache';
  import { putRegion } from '../db/store';
  import { app } from '../state/app.svelte';
  import { downloads, estimateArea, newRegion } from '../state/downloads.svelte';
  import { ui } from '../state/ui.svelte';
  import MapView, { type MapMove } from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';

  let view = $state.raw<MapMove | null>(null);
  let name = $state('');
  let starting = $state(false);

  /** The framed area: the view with a sixth trimmed from each side, as the frame shows. */
  const area = $derived.by((): Bounds | null => {
    if (!view) return null;
    const [w, s, e, n] = view.bounds;
    const dx = (e - w) / 6;
    const dy = (n - s) / 6;
    return [w + dx, s + dy, e - dx, n - dy];
  });
  const estimate = $derived(area ? estimateArea(area, app.settings.baseMap === 'satellite') : null);
  const tooBig = $derived(!!estimate && estimate.tiles > MAX_DOWNLOAD_TILES);

  async function download() {
    if (!area || tooBig || starting) return;
    starting = true;
    try {
      const region = newRegion({ id: newId(), name: name.trim() || `Area ${app.regions.length + 1}`, bounds: area, satellite: app.settings.baseMap === 'satellite' });
      await putRegion(region);
      await app.refresh();
      void downloads.run(region);
      ui.close();
      ui.notify(online() ? `Downloading “${region.name}”. It carries on while you use the app.` : `“${region.name}” will download when there’s a signal.`, 'info');
    } finally {
      starting = false;
    }
  }
</script>

<ScreenHeader title="Download an area" onback={() => ui.close()} />

<div class="planner">
  <div class="planner-map area-map">
    <MapView label="Map. Move and zoom it to frame the area." center={app.settings.lastView?.center ?? null} zoom={Math.min(13, Math.max(9, app.settings.lastView?.zoom ?? 11))} onmove={(v) => (view = v)}>
      <div class="area-frame" aria-hidden="true"></div>
    </MapView>
  </div>

  <label class="field">
    <span class="t-field-label">Name</span>
    <input class="input" id="areaName" type="text" maxlength="80" placeholder="Cairngorms, say" bind:value={name} />
  </label>

  <ActionBar>
    {#snippet summary()}
      <div class="plan-summary">
        <span class="t-stat" id="areaSize">{estimate ? `≈ ${formatBytes(estimate.bytes)}` : '…'}</span>
        <span class="t-data-small">{tooBig ? 'Too big: zoom in to frame less' : estimate ? `${estimate.tiles.toLocaleString()} tiles, with contours${app.settings.baseMap === 'satellite' ? ' and satellite' : ''}` : 'Move the map to frame it'}</span>
      </div>
    {/snippet}
    <button type="button" class="btn btn-primary" id="downloadArea" disabled={!area || tooBig || starting} onclick={download}><Icon name="download" size={18} />Download</button>
  </ActionBar>
</div>
