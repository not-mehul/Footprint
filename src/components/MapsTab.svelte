<script lang="ts">
  // Offline maps: areas downloaded (and the corridors along routes), map
  // files side-loaded from the phone, and what browsing has kept. The FAB
  // offers downloading an area or adding a file.
  import { Switch, WavyProgress } from 'dusk-dawn';
  import { deleteRegion } from '../db/store';
  import type { MapPack, MapRegion } from '../domain/model';
  import { formatBytes, formatDay } from '../domain/units';
  import { cacheUsage, clearBrowsedTiles } from '../map/tilecache';
  import { isNative } from '../platform/native';
  import { app } from '../state/app.svelte';
  import { downloads } from '../state/downloads.svelte';
  import { addPackFile, addPackNative, removePack, setPackEnabled, type AddResult } from '../state/mapfiles';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';

  let usage = $state.raw<{ pinned: number; browsed: number; count: number } | null>(null);
  let hidden = $state.raw<string[]>([]);
  let adding = $state(false);
  let picker = $state<HTMLInputElement>();

  $effect(() => {
    void app.revision;
    void cacheUsage().then((u) => (usage = u));
  });

  const regions = $derived(app.regions.filter((r) => !hidden.includes(r.id)));
  const packs = $derived(app.packs.filter((p) => !hidden.includes(p.id)));
  const KIND = { vector: 'Map', raster: 'Picture map', terrain: 'Terrain' };

  /** Undo, not a confirm (style.md §8.12): it goes when the toast does. */
  function later(id: string, label: string, run: () => Promise<void>) {
    hidden = [...hidden, id];
    ui.notify(`Deleted “${label}”.`, 'info', {
      label: 'Undo',
      run: () => (hidden = hidden.filter((h) => h !== id)),
      dismissed: () => void run().finally(() => (hidden = hidden.filter((h) => h !== id))),
    });
  }

  function removeRegion(r: MapRegion) {
    downloads.stop(r.id);
    later(r.id, r.name, async () => {
      await deleteRegion(r.id);
      await app.refresh();
    });
  }

  function dropPack(p: MapPack) {
    later(p.id, p.name, () => removePack(p));
  }

  async function clearBrowsed() {
    const n = await clearBrowsedTiles();
    usage = await cacheUsage();
    ui.notify(n ? `Cleared ${n.toLocaleString()} map tiles kept from browsing. Downloaded areas stay.` : 'Nothing to clear.', 'info');
  }

  function report(result: AddResult) {
    if (!result) return;
    if (result.ok) ui.notify(`Added “${result.pack.name}”.`, 'success');
    else ui.notify(result.message, 'error');
  }

  async function addFile() {
    ui.mapChoices = false;
    if (!isNative()) {
      picker?.click();
      return;
    }
    adding = true;
    try {
      report(await addPackNative());
    } catch {
      ui.notify('Couldn’t read that file. Nothing was added.', 'error');
    } finally {
      adding = false;
    }
  }

  async function picked(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    adding = true;
    try {
      report(await addPackFile(file));
    } finally {
      adding = false;
    }
  }

  function area() {
    ui.mapChoices = false;
    ui.open({ kind: 'area' });
  }
</script>

<div id="view-maps" class="stack" role="tabpanel" aria-labelledby="tab-maps">
  {#if !regions.length && !packs.length}
    <div class="empty-state" id="mapsEmpty">
      <Icon name="cloudOff" />
      <p class="empty-title">No offline maps yet</p>
      <p class="empty-text">Download an area before you lose signal, and the map, contours and trail-finding work without it.</p>
      <button type="button" class="btn btn-secondary" onclick={area}>Download an area</button>
    </div>
  {/if}

  {#if regions.length}
    <h2 class="t-section-label section-label">Downloaded</h2>
    <ul class="panel menu-list region-list">
      {#each regions as r (r.id)}
        {@const job = downloads.job(r.id)}
        <li class="region-row" data-id={r.id}>
          <div class="menu-row">
            <Icon name={r.routeId ? 'route' : 'squareDashed'} size={20} />
            <span class="menu-row-text">
              {r.name}
              <span class="t-hint row-hint">
                {#if job?.state === 'running'}Downloading…{:else if job?.state === 'offline'}Waiting for a signal{:else if r.remaining > 0}{r.remaining.toLocaleString()} tiles to go{:else}{formatBytes(r.bytes)} · {formatDay(r.createdAt)}{/if}
              </span>
            </span>
            {#if job?.state === 'running' || job?.state === 'offline'}
              <button type="button" class="btn-icon" aria-label="Pause the download of {r.name}" onclick={() => downloads.stop(r.id)}><Icon name="pause" size={18} /></button>
            {:else if r.remaining > 0}
              <button type="button" class="btn-icon" aria-label="Resume the download of {r.name}" onclick={() => void downloads.run(r)}><Icon name="download" size={18} /></button>
            {/if}
            <button type="button" class="btn-icon" aria-label="Delete {r.name}" onclick={() => removeRegion(r)}><Icon name="trash" size={18} /></button>
          </div>
          {#if job && job.state !== 'stopped'}
            <WavyProgress value={job.done / Math.max(1, job.total)} label="{Math.round((job.done / Math.max(1, job.total)) * 100)}% of {r.name}" />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if packs.length}
    <h2 class="t-section-label section-label">Map files</h2>
    <div class="panel pack-list">
      {#each packs as p (p.id)}
        <div class="pack-row" data-id={p.id}>
          <Switch checked={p.enabled} label={p.name} hint="{KIND[p.kind]} · {p.format === 'pmtiles' ? 'PMTiles' : 'MBTiles'} · {formatBytes(p.bytes)} · zoom {p.minZoom}–{p.maxZoom}" onchange={(v) => void setPackEnabled(p, v)} />
          <button type="button" class="btn-icon" aria-label="Delete {p.name}" onclick={() => dropPack(p)}><Icon name="trash" size={18} /></button>
        </div>
      {/each}
    </div>
  {/if}
  {#if adding}<WavyProgress label="Reading the map file" />{/if}

  <h2 class="t-section-label section-label">Kept from browsing</h2>
  <div class="panel settings-group">
    <div class="settings-row">
      <span class="settings-row-icon"><Icon name="database" size={20} /></span>
      <span class="settings-row-text">
        <span class="settings-row-title">Map tiles on this phone</span>
        <span class="settings-row-hint">{usage ? `${usage.pinned ? `${formatBytes(usage.pinned)} in downloads` : 'Nothing downloaded yet'}, ${formatBytes(usage.browsed)} from browsing` : '…'}</span>
      </span>
      <button type="button" class="btn btn-muted" id="clearBrowsed" disabled={!usage?.browsed} onclick={clearBrowsed}>Clear</button>
    </div>
    <Switch id="autoCache" checked={app.settings.autoCache} label="Keep what I look at" hint="Tiles you’ve seen stay on the phone, up to 300 MB, so they’re there offline." onchange={(v) => void app.set({ autoCache: v })} />
  </div>
  <p class="t-hint maps-credit">Map data © OpenStreetMap contributors, tiles from OpenFreeMap; terrain from Mapzen’s Terrain Tiles on AWS.</p>
</div>

<input bind:this={picker} type="file" class="visually-hidden" accept=".pmtiles" aria-label="Map file to add" tabindex="-1" onchange={(e) => void picked(e.currentTarget)} />

<button type="button" class="fab" id="addMap" aria-label="Add an offline map" title="Add an offline map" onclick={() => (ui.mapChoices = true)}>
  <Icon name="plus" size={22} />
</button>

{#if ui.mapChoices}
  <Modal title="Add an offline map" closeLabel="Close" onclose={() => (ui.mapChoices = false)}>
    <div class="choice-grid">
      <button type="button" class="choice-card" id="chooseArea" onclick={area}>
        <Icon name="squareDashed" size={20} />
        <span class="choice-card-title">Download an area</span>
        <span class="choice-card-text">Frame it on the map; see its size first.</span>
      </button>
      <button type="button" class="choice-card" id="chooseFile" onclick={addFile}>
        <Icon name="file" size={20} />
        <span class="choice-card-title">Add a map file</span>
        <span class="choice-card-text">{isNative() ? 'A .pmtiles or .mbtiles file on the phone.' : 'A .pmtiles file.'}</span>
      </button>
    </div>
  </Modal>
{/if}
