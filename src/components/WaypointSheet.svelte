<script lang="ts">
  // A pin and its trail note (style.md §8.11): what kind it is (a compact
  // grid of six, icon over word, so the name and note are in view at once),
  // a name and a note. New pins are kept with Save; a pin can be
  // deleted with Undo.
  import { deleteWaypoint, putPhoto, putWaypoint, waypointPhotos } from '../db/store';
  import type { Photo } from '../domain/model';
  import { addPhotos, PhotoUrls } from '../state/photos';
  import PhotoStrip from './PhotoStrip.svelte';
  import { db } from '../db/database';
  import { newId, WAYPOINT_CATEGORIES, type Waypoint, type WaypointCategory } from '../domain/model';
  import { elevationUnit, elevationValue } from '../domain/units';
  import { CATEGORY } from '../lib/categories';
  import { app } from '../state/app.svelte';
  import { ui, type WaypointDraft } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import Sheet from './ui/Sheet.svelte';

  let { draft }: { draft: WaypointDraft } = $props();

  let existing = $state.raw<Waypoint | null>(null);
  // svelte-ignore state_referenced_locally
  let category = $state<WaypointCategory>(draft.category ?? 'general');
  // svelte-ignore state_referenced_locally
  let name = $state(draft.name ?? '');
  let note = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!draft.id) return;
    void db()
      .waypoints.get(draft.id)
      .then((w) => {
        if (!w) return;
        existing = w;
        category = w.category;
        name = w.name;
        note = w.note;
      });
  });

  // A kept pin's photos.
  let photos = $state.raw<Photo[]>([]);
  let photoOpen = $state<string | null>(null);
  let addingPhotos = $state(false);
  const urls = new PhotoUrls();
  $effect(() => () => urls.clear());
  $effect(() => {
    void app.revision;
    if (existing) void waypointPhotos(existing.id).then((p) => (photos = p));
  });
  const urlOf = (p: Photo, which: 'thumb' | 'image') => urls.get(`${p.id}:${which}`, which === 'thumb' ? p.thumb : p.image);
  async function keepPhotos(files: File[]) {
    addingPhotos = true;
    try {
      await addPhotos(files, { waypoint: existing });
    } finally {
      addingPhotos = false;
    }
  }

  function close() {
    ui.waypointDraft = null;
  }

  async function save() {
    if (saving) return;
    saving = true;
    const now = Date.now();
    const w: Waypoint = existing
      ? { ...existing, category, name: name.trim() || CATEGORY[category].label, note: note.trim() }
      : {
          id: newId(),
          sessionId: draft.sessionId,
          routeId: draft.routeId,
          name: name.trim() || CATEGORY[category].label,
          note: note.trim(),
          category,
          latitude: draft.latitude,
          longitude: draft.longitude,
          elevationMeters: draft.elevationMeters,
          createdAt: now,
          updatedAt: now,
        };
    try {
      await putWaypoint(w);
      await app.refresh();
      close();
      if (!existing) ui.notify(`Pinned “${w.name}”.`, 'success');
    } catch {
      ui.notify('Couldn’t keep the pin. Try again.', 'error');
    } finally {
      saving = false;
    }
  }

  async function remove() {
    const w = existing;
    if (!w) return;
    const held = await waypointPhotos(w.id);
    await deleteWaypoint(w.id);
    await app.refresh();
    close();
    ui.notify(`Deleted “${w.name}”.`, 'info', {
      label: 'Undo',
      run: () =>
        void (async () => {
          await putWaypoint(w);
          for (const p of held) await putPhoto(p);
          await app.refresh();
        })(),
    });
  }
</script>

<Sheet title={existing ? 'Edit pin' : 'Drop a pin'} onclose={close}>
  {#snippet actions()}
    {#if existing}
      <button type="button" class="btn-icon" aria-label="Delete pin" title="Delete" onclick={remove}><Icon name="trash" size={20} /></button>
    {/if}
  {/snippet}

  <div class="field">
    <span class="t-field-label" id="pinKindLabel">What’s here</span>
    <div class="kind-grid" role="radiogroup" aria-labelledby="pinKindLabel">
      {#each WAYPOINT_CATEGORIES as c (c)}
        <button type="button" class="kind-option dd-pressable" class:is-hazard={c === 'hazard'} role="radio" aria-checked={category === c} data-category={c} title={CATEGORY[c].text} onclick={() => (category = c)}>
          <Icon name={CATEGORY[c].icon} size={20} />
          <span>{CATEGORY[c].label}</span>
        </button>
      {/each}
    </div>
  </div>

  <label class="field">
    <span class="t-field-label">Name</span>
    <input class="input" id="pinName" type="text" maxlength="80" placeholder={CATEGORY[category].label} bind:value={name} />
  </label>
  <label class="field">
    <span class="t-field-label">Note</span>
    <textarea class="textarea" id="pinNote" rows="2" maxlength="2000" placeholder="Flowing well in May; filter it." bind:value={note}></textarea>
  </label>
  {#if existing}
    <div class="field">
      <span class="t-field-label">Photos</span>
      <PhotoStrip {photos} {urlOf} onadd={(f) => void keepPhotos(f)} open={photoOpen} onopen={(pid) => (photoOpen = pid)} busy={addingPhotos} />
    </div>
  {/if}
  <p class="t-data-small pin-where">
    {draft.latitude.toFixed(5)}, {draft.longitude.toFixed(5)}{#if draft.elevationMeters !== null}&nbsp;· {elevationValue(draft.elevationMeters, app.settings.units)} {elevationUnit(app.settings.units)}{/if}
  </p>

  {#snippet footer()}
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={close}>Cancel</button>
      <button type="button" class="btn btn-primary" id="savePin" disabled={saving} onclick={save}>Save</button>
    </div>
  {/snippet}
</Sheet>
