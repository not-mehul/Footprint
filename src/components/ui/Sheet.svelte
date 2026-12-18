<script lang="ts">
  // style.md §8.11: rises from the bottom on phones, a modal from 900px up.
  // Swipe down on the handle or the header to dismiss (sheetDrag); it slides
  // back down as it closes (dialogOut). A toast raised while it is open sits
  // above its foot by itself.
  import type { Snippet } from 'svelte';
  import { dialogOut, sheetDrag } from 'dusk-dawn';
  
  import { ui } from '../../state/ui.svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    onclose: () => void;
    children: Snippet;
    /** Small icon buttons in the header, before Close (Edit, say). */
    actions?: Snippet;
    /** The sheet's main action, held at its foot while the body scrolls. */
    footer?: Snippet;
  }

  let { title, onclose, children, actions, footer }: Props = $props();
  // Sheets can stack (a detail over a list), so each needs its own title id.
  const uid = $props.id();
  const titleId = `sheet-title-${uid}`;
  let dialog: HTMLDialogElement;

  $effect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    const popOverlay = ui.pushOverlay(onclose);
    return () => {
      popOverlay();
      if (dialog.open) dialog.close();
      // Back to where it was opened from, unless the person has already moved on while it left.
      const now = document.activeElement;
      if (returnTo?.isConnected && (!now || now === document.body || dialog.contains(now))) returnTo.focus();
    };
  });
</script>

<dialog
  bind:this={dialog}
  class="sheet"
  aria-labelledby={titleId}
  use:sheetDrag={{ onclose }}
  out:dialogOut|global
  oncancel={(e) => {
    // Escape plays the exit too.
    e.preventDefault();
    onclose();
  }}
  onclick={(e) => {
    if (e.target === dialog) onclose();
  }}
>
  <div class="sheet-grip">
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="sheet-head">
      <h2 class="sheet-title" id={titleId}>{title}</h2>
      {#if actions}<div class="sheet-head-actions">{@render actions()}</div>{/if}
      <button type="button" class="btn-icon sheet-close" aria-label="Close" title="Close" onclick={onclose}><Icon name="x" size={20} /></button>
    </div>
  </div>
  <div class="sheet-body">
    <div class="form-stack">{@render children()}</div>
  </div>
  {#if footer}<div class="sheet-foot btn-row">{@render footer()}</div>{/if}
</dialog>
