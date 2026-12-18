<script lang="ts">
  // Quick Start (style.md §8.1): a tap records the last profile at once;
  // holding offers Run, Hike or following a route. While recording, it
  // opens the live screen instead.
  import { hold } from 'dusk-dawn';
  import { quickStart } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { recorder } from '../state/recorder.svelte';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';

  const type = $derived(app.settings.lastActivityType);

  function start() {
    if (recorder.active) ui.open({ kind: 'live' });
    else void quickStart(type);
  }
</script>

<button
  type="button"
  class="fab"
  id="quickStart"
  aria-label={recorder.active ? 'Open the activity being recorded' : `Start a ${type}. Hold for more`}
  title={recorder.active ? 'Recording' : `Start a ${type}`}
  disabled={recorder.phase === 'starting'}
  onclick={start}
  use:hold={() => {
    if (!recorder.active) ui.startChoices = true;
  }}
>
  <Icon name={recorder.active ? 'activity' : 'play'} size={22} />
</button>
