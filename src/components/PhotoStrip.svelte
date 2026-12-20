<script lang="ts">
  // The photos of an activity or a pin: a row of thumbnails, Add photos
  // (the camera or the gallery, as the phone offers), and a viewer with
  // when it was taken and Remove.
  import type { Photo } from '../domain/model';
  import { formatClock, formatDay } from '../domain/units';
  import { removePhoto } from '../state/photos';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';

  interface Props {
    photos: readonly Photo[];
    urlOf: (photo: Photo, which: 'thumb' | 'image') => string;
    onadd: (files: File[]) => void;
    /** A photo opened from elsewhere (the map). */
    open?: string | null;
    onopen?: (id: string | null) => void;
    busy?: boolean;
  }

  let { photos, urlOf, onadd, open = null, onopen, busy = false }: Props = $props();
  let picker = $state<HTMLInputElement>();
  const shown = $derived(photos.find((p) => p.id === open) ?? null);
  const index = $derived(shown ? photos.indexOf(shown) : -1);

  function picked(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length) onadd(files);
  }

  function remove(p: Photo) {
    onopen?.(null);
    void removePhoto(p);
  }

  function step(by: number) {
    const next = photos[(index + by + photos.length) % photos.length];
    if (next) onopen?.(next.id);
  }
</script>

<div class="photo-strip">
  <ul class="photo-grid dd-stagger">
    {#each photos as p (p.id)}
      <li>
        <button type="button" class="photo-thumb" aria-label="Photo, {formatClock(p.takenAt)}" onclick={() => onopen?.(p.id)}>
          <img src={urlOf(p, 'thumb')} alt="" loading="lazy" />
        </button>
      </li>
    {/each}
    <li>
      <button type="button" class="photo-add" id="addPhotos" disabled={busy} onclick={() => picker?.click()}>
        <Icon name="plus" size={20} /><span>{busy ? 'Keeping…' : 'Add photos'}</span>
      </button>
    </li>
  </ul>
  <input bind:this={picker} type="file" class="visually-hidden" id="photoFile" aria-label="Photos to add" accept="image/*" multiple tabindex="-1" onchange={(e) => picked(e.currentTarget)} />
</div>

{#if shown}
  <Modal title={`${formatDay(shown.takenAt)} · ${formatClock(shown.takenAt)}`} closeLabel="Close" onclose={() => onopen?.(null)}>
    <figure class="photo-view">
      <img src={urlOf(shown, 'image')} alt="Photo taken {formatDay(shown.takenAt)} at {formatClock(shown.takenAt)}" width={shown.width} height={shown.height} />
      {#if shown.latitude === null}<figcaption class="t-hint">Not on the map: the photo doesn’t say where, and it wasn’t taken during the activity.</figcaption>{/if}
    </figure>
    <div class="btn-row">
      {#if photos.length > 1}
        <button type="button" class="btn-icon" aria-label="Previous photo" onclick={() => step(-1)}><Icon name="chevronLeft" size={20} /></button>
        <button type="button" class="btn-icon" aria-label="Next photo" onclick={() => step(1)}><Icon name="chevronRight" size={20} /></button>
      {/if}
      <button type="button" class="btn btn-muted" id="removePhoto" onclick={() => remove(shown)}><Icon name="trash" size={16} />Remove</button>
    </div>
  </Modal>
{/if}
