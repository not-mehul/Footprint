<script lang="ts">
  // Holding the Quick Start FAB (style.md §8.1, §8.3): what kind of
  // activity, and a route to follow if one is wanted.
  import type { ActivityType } from '../domain/model';
  import { formatDistance } from '../domain/units';
  import { quickStart } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import Modal from './ui/Modal.svelte';
  import Icon from './ui/Icon.svelte';

  let type = $state<ActivityType>(app.settings.lastActivityType);
  let routeId = $state<string | null>(null);

  const KINDS: { id: ActivityType; label: string; text: string }[] = [
    { id: 'run', label: 'Run', text: 'Pace per km and splits, a stop counted from a walk.' },
    { id: 'hike', label: 'Hike', text: 'Climb and grade first, a slow scramble still moving.' },
  ];

  function close() {
    ui.startChoices = false;
  }

  function start() {
    close();
    void quickStart(type, routeId);
  }
</script>

<Modal title="Start recording" closeLabel="Close" onclose={close}>
  <div class="choice-grid" role="group" aria-label="Activity">
    {#each KINDS as k (k.id)}
      <button type="button" class="choice-card" aria-pressed={type === k.id} onclick={() => (type = k.id)}>
        <Icon name={k.id === 'run' ? 'activity' : 'mountain'} size={20} />
        <span class="choice-card-title">{k.label}</span>
        <span class="choice-card-text">{k.text}</span>
      </button>
    {/each}
  </div>

  {#if app.routes.length}
    <h3 class="t-section-label">Follow a route</h3>
    <ul class="menu-list start-routes" role="radiogroup" aria-label="Route to follow">
      <li>
        <button type="button" class="menu-row choice-row" role="radio" aria-checked={routeId === null} onclick={() => (routeId = null)}>
          <Icon name="footprints" size={20} />
          <span class="menu-row-text">No route, just record</span>
          {#if routeId === null}<Icon name="check" size={18} />{/if}
        </button>
      </li>
      {#each app.routes.slice(0, 8) as r (r.id)}
        <li>
          <button type="button" class="menu-row choice-row" role="radio" aria-checked={routeId === r.id} onclick={() => (routeId = r.id)}>
            <Icon name="route" size={20} />
            <span class="menu-row-text">{r.name}</span>
            <span class="menu-row-value">{formatDistance(r.distanceMeters, app.settings.units)}</span>
            {#if routeId === r.id}<Icon name="check" size={18} />{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="btn-row">
    <button type="button" class="btn btn-muted" onclick={close}>Cancel</button>
    <button type="button" class="btn btn-primary" id="startRecording" onclick={start}>Start {type}</button>
  </div>
</Modal>
