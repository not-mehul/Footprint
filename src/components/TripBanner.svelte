<script lang="ts">
  // The trip told to someone: while out, one quiet line with I'm back; once
  // the time to be back by has passed, a warning with your position ready
  // to send, and I'm back.
  import { formatClock } from '../domain/units';
  import { currentPosition } from '../platform/tracker';
  import { app } from '../state/app.svelte';
  import { endTrip } from '../state/trip';
  import { ui } from '../state/ui.svelte';
  import LocationSheet from './LocationSheet.svelte';
  import Icon from './ui/Icon.svelte';

  const trip = $derived(app.settings.trip);
  let where = $state.raw<{ lat: number; lon: number; accuracy: number; elevation: number | null } | null>(null);
  let finding = $state(false);

  async function sendWhere() {
    finding = true;
    try {
      const pos = await currentPosition();
      if (!pos) {
        ui.notify('Couldn’t find your position. Try again under open sky.', 'error');
        return;
      }
      where = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, elevation: pos.coords.altitude };
    } finally {
      finding = false;
    }
  }
</script>

{#if trip}
  {#if ui.tripDue}
    <div class="notice is-error trip-banner" id="tripBanner" role="alert">
      <Icon name="triangleAlert" size={20} />
      <span class="notice-text">
        <span class="notice-title">You planned to be back by {formatClock(trip.backBy)}</span>
        <span class="notice-detail">{trip.name}. If you need help, send where you are.</span>
      </span>
      <div class="trip-actions">
        <button type="button" class="btn btn-secondary" id="tripWhere" disabled={finding} onclick={() => void sendWhere()}><Icon name="share" size={16} />Where I am</button>
        <button type="button" class="btn btn-primary" id="tripBack" onclick={() => void endTrip()}><Icon name="check" size={16} />I’m back</button>
      </div>
    </div>
  {:else}
    <div class="notice trip-banner" id="tripBanner" role="status">
      <Icon name="clock" size={20} />
      <span class="notice-text">
        <span class="notice-title">Out on {trip.name}</span>
        <span class="notice-detail">Back by {formatClock(trip.backBy)}{trip.reminder ? ', with a reminder then' : ''}</span>
      </span>
      <button type="button" class="btn btn-muted" id="tripBack" onclick={() => void endTrip()}>I’m back</button>
    </div>
  {/if}
{/if}

{#if where}
  <LocationSheet lat={where.lat} lon={where.lon} accuracy={where.accuracy} elevation={where.elevation} onclose={() => (where = null)} />
{/if}
