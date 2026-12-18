<script lang="ts">
  // A hairline grid of StatTiles, `columns` across (two on a narrow phone
  // when asked for more than three).
  import type { Snippet } from 'svelte';

  interface Props {
    columns?: 2 | 3 | 4;
    label?: string;
    class?: string;
    children: Snippet;
  }

  let { columns = 3, label, class: extra = '', children }: Props = $props();
</script>

<div class="hairline-grid figures cols-{columns} {extra}" role={label ? 'group' : undefined} aria-label={label}>
  {@render children()}
</div>
