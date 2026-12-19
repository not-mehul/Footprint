<script lang="ts">
  // One figure in a hairline grid (style.md §8.15). A hero figure is the one
  // that matters (the distance); primary ones are read at a glance on the
  // trail; secondary ones are there when wanted.
  import type { Snippet } from 'svelte';

  interface Props {
    label: string;
    value?: string;
    /** Set small after the figure ("km", "/km"), where the label has no room for it. */
    unit?: string;
    size?: 'hero' | 'primary' | 'secondary';
    /** Spans the whole row. */
    wide?: boolean;
    id?: string;
    /** A clock-driven figure, masked in the screenshot tests. */
    clock?: boolean;
    /** In place of `value`, for a figure with an action on it (countUp). */
    children?: Snippet;
  }

  let { label, value = '', unit, size = 'primary', wide = false, id, clock = false, children }: Props = $props();
</script>

<div class="stat-tile figure is-{size}" class:is-wide={wide}>
  <span class="t-stat figure-value" {id} data-clock={clock ? '' : undefined}>
    {#if children}{@render children()}{:else}{value}{/if}{#if unit && (children || value !== '–')}<span class="figure-unit">{unit}</span>{/if}
  </span>
  <span class="t-field-label">{label}</span>
</div>
