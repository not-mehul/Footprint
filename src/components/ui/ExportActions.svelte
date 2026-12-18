<script lang="ts">
  // The "Send" group of a More menu (style.md §8.24): Share GPX, Save GPX
  // and GeoJSON as tiles across the full width, and Health on the phone.
  import type { ExportFormat } from '../../state/actions';
  import Icon from './Icon.svelte';

  interface Props {
    busy?: boolean;
    onexport: (format: ExportFormat, how: 'share' | 'save') => void;
    /** Sends to Health Connect, where there is one. */
    onhealth?: (() => void) | null;
  }

  let { busy = false, onexport, onhealth = null }: Props = $props();
</script>

<section class="menu-group" aria-labelledby="sendLabel">
  <h3 class="t-section-label" id="sendLabel">Send</h3>
  <div class="menu-tiles export-tiles" class:has-four={!!onhealth}>
    <button type="button" class="menu-tile" id="shareGpx" disabled={busy} onclick={() => onexport('gpx', 'share')}><Icon name="share" size={20} />Share GPX</button>
    <button type="button" class="menu-tile" id="saveGpx" disabled={busy} onclick={() => onexport('gpx', 'save')}><Icon name="download" size={20} />Save GPX</button>
    <button type="button" class="menu-tile" id="saveGeojson" disabled={busy} onclick={() => onexport('geojson', 'save')}><Icon name="file" size={20} />GeoJSON</button>
    {#if onhealth}
      <button type="button" class="menu-tile" id="sendHealth" disabled={busy} onclick={onhealth}><Icon name="heartPulse" size={20} />Health</button>
    {/if}
  </div>
</section>
