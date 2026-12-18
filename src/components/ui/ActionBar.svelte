<script lang="ts">
  // The docked action bar (style.md §8.22): held at the bottom of the screen
  // above the safe area while the page scrolls, with the screen's primary
  // action in it. A toast rises above it.
  import type { Snippet } from 'svelte';
  import { liftToastAbove } from 'dusk-dawn';

  interface Props {
    /** A short live summary on the left (a figure, a state). */
    summary?: Snippet;
    children: Snippet;
    id?: string;
  }

  let { summary, children, id }: Props = $props();
</script>

<div class="action-bar dock" {id} use:liftToastAbove>
  {#if summary}<div class="action-bar-summary">{@render summary()}</div>{/if}
  <div class="dock-actions" class:is-trailing={!!summary}>{@render children()}</div>
</div>
