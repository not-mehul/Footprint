<script lang="ts">
  // Where you are, written every way someone might need it: a rescue team
  // on the phone, a paper map, a friend's phone. Worked out on the phone,
  // so it works with no data; a text message goes with no data too.
  import { positionText } from '../domain/coords';
  import { formatElevation } from '../domain/units';
  import { copyText, shareText } from '../platform/output';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import Sheet from './ui/Sheet.svelte';

  interface Props {
    lat: number;
    lon: number;
    accuracy?: number | null;
    elevation?: number | null;
    /** "My position", or a place's name. */
    title?: string;
    onclose: () => void;
  }

  let { lat, lon, accuracy = null, elevation = null, title = 'My position', onclose }: Props = $props();
  const pos = $derived(positionText(lat, lon));
  const units = $derived(app.settings.units);

  const message = $derived(
    [
      title === 'My position' ? 'My location:' : `${title}:`,
      pos.latLon,
      pos.osGrid ? `OS grid ${pos.osGrid}` : null,
      pos.utm ? `UTM ${pos.utm}` : null,
      accuracy ? `(to about ${Math.round(accuracy)} m)` : null,
      `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=16/${lat.toFixed(5)}/${lon.toFixed(5)}`,
    ]
      .filter(Boolean)
      .join('\n'),
  );
  const sms = $derived(`sms:?&body=${encodeURIComponent(message)}`);

  async function copy(text: string, what: string) {
    ui.notify((await copyText(text)) ? `${what} copied.` : 'Couldn’t copy. Long-press the text to select it.', 'info');
  }

  async function share() {
    const r = await shareText(title, message);
    if (r === 'copied') ui.notify('Copied, ready to paste.', 'info');
    if (r === 'failed') ui.notify('Couldn’t share. Long-press the text to select it.', 'error');
  }
</script>

<Sheet {title} {onclose}>
  <dl class="coords" id="coords">
    {#each [{ id: 'latlon', label: 'Latitude, longitude', value: pos.latLon }, { id: 'dms', label: 'Degrees, minutes, seconds', value: pos.dms }, ...(pos.osGrid ? [{ id: 'osgrid', label: 'OS grid reference', value: pos.osGrid }] : []), ...(pos.utm ? [{ id: 'utm', label: 'UTM', value: pos.utm }] : [])] as row (row.id)}
      <div class="coords-row">
        <dt class="t-field-label">{row.label}</dt>
        <dd class="coords-value t-data" id={`coord-${row.id}`}>{row.value}</dd>
        <button type="button" class="btn-icon" aria-label={`Copy ${row.label}`} title="Copy" onclick={() => void copy(row.value, row.label)}><Icon name="copy" size={18} /></button>
      </div>
    {/each}
  </dl>
  <p class="t-hint">
    {[accuracy ? `To about ${Math.round(accuracy)} m.` : null, elevation !== null && elevation !== undefined ? `Height ${formatElevation(elevation, units)}.` : null, 'Worked out on the phone, so it works with no signal.'].filter(Boolean).join(' ')}
  </p>
  {#snippet footer()}
    <div class="coords-actions">
      <a class="btn btn-secondary" href={sms} id="textLocation"><Icon name="messageSquare" size={18} />Text it</a>
      <button type="button" class="btn btn-primary" id="shareLocation" onclick={() => void share()}><Icon name="share" size={18} />Share</button>
    </div>
  {/snippet}
</Sheet>
