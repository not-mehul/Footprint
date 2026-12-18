<script lang="ts">
  // The activity being recorded (a timer chip, style.md §8.19), under the
  // tabs while it runs, so the live screen is one tap away from anywhere.
  import { distanceValue, distanceUnit, formatDuration } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';

  const paused = $derived(recorder.phase === 'paused');
  const units = $derived(app.settings.units);
</script>

<div class="timer-chip recording-chip" class:is-paused={paused} role="timer" aria-live="off" id="recordingChip">
  <button type="button" class="timer-chip-label" onclick={() => ui.open({ kind: 'live' })} aria-label="Open the {recorder.session?.name ?? 'activity'} being recorded">
    <span>{recorder.session?.name ?? 'Recording'}</span>
    <span>{paused ? 'Paused' : `${distanceValue(recorder.stats?.distance ?? 0, units)} ${distanceUnit(units)}`}</span>
  </button>
  <span class="timer-chip-time">{formatDuration(recorder.elapsedMs)}</span>
  {#if paused}
    <button type="button" class="btn-icon" aria-label="Resume" onclick={() => void recorder.resume()}><Icon name="play" /></button>
  {:else}
    <button type="button" class="btn-icon" aria-label="Pause" onclick={() => void recorder.pause()}><Icon name="pause" /></button>
  {/if}
</div>
