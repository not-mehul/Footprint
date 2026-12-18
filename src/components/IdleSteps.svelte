<script lang="ts">
  // The idle dock's toy (style.md §11.3): tap and a footprint is left, left
  // foot then right, walking across the dock. Twenty and the egg hatches.
  import { hatch } from '../state/delight';
  import Icon from './ui/Icon.svelte';

  let steps = $state(0);
  const shown = $derived(Array.from({ length: Math.min(steps, 8) }, (_, i) => steps - Math.min(steps, 8) + i));

  function step() {
    steps += 1;
    if (steps === 20) hatch('trail', 'Twenty steps and nowhere to be. That’s a walk.');
  }
</script>

<button type="button" class="idle-steps" onclick={step} aria-label="Take a step ({steps} so far)">
  <span class="idle-steps-trail" aria-hidden="true">
    {#each shown as n (n)}
      <span class="idle-step" class:is-right={n % 2 === 1}><Icon name="footprints" size={18} /></span>
    {/each}
  </span>
  <span class="t-hint">{steps === 0 ? 'Tap to walk' : `${steps} ${steps === 1 ? 'step' : 'steps'}`}</span>
</button>
