<script lang="ts">
  // A secondary screen's header (style.md §8.8): the back chevron, the
  // title, an optional status line under it, and up to two icon actions.
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    onback: () => void;
    backLabel?: string;
    backId?: string;
    /** A short line under the title ("Recording · ±5 m"). */
    status?: Snippet;
    actions?: Snippet;
  }

  let { title, onback, backLabel = 'Back', backId, status, actions }: Props = $props();
</script>

<header class="screen-header">
  <button type="button" class="btn-icon screen-header-back" id={backId} aria-label={backLabel} title={backLabel} onclick={onback}>
    <Icon name="chevronLeft" size={22} />
  </button>
  {#if status}
    <div class="header-titles">
      <h1 class="screen-header-title">{title}</h1>
      <p class="header-status t-data-small">{@render status()}</p>
    </div>
  {:else}
    <h1 class="screen-header-title">{title}</h1>
  {/if}
  {#if actions}<div class="screen-header-actions">{@render actions()}</div>{/if}
</header>

<style>
  .header-titles {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .header-status {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    overflow: hidden;
    color: var(--text-dim);
    white-space: nowrap;
  }
</style>
