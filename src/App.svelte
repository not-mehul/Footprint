<script lang="ts">
  import type { Snippet } from 'svelte';
  import { IconTabs, LoadingIndicator, Toast, axisStage, eyebrowDate, konami, markStuck, play, secretTaps } from 'dusk-dawn';
  import { applyTheme, setForceDark } from './platform/theme';
  import { app } from './state/app.svelte';
  import { recorder } from './state/recorder.svelte';
  import { TABS, ui, type Tab } from './state/ui.svelte';
  import { cheer, hatch } from './state/delight';
  import Icon from './components/ui/Icon.svelte';
  import Modal from './components/ui/Modal.svelte';
  import IdleDock from './components/ui/IdleDock.svelte';
  import IdleSteps from './components/IdleSteps.svelte';
  import MapTab from './components/MapTab.svelte';
  import ActivitiesTab from './components/ActivitiesTab.svelte';
  import RoutesTab from './components/RoutesTab.svelte';
  import MapsTab from './components/MapsTab.svelte';
  import LiveScreen from './components/LiveScreen.svelte';
  import ActivityScreen from './components/ActivityScreen.svelte';
  import RouteScreen from './components/RouteScreen.svelte';
  import PlannerScreen from './components/PlannerScreen.svelte';
  import DiscoverScreen from './components/DiscoverScreen.svelte';
  import TrailScreen from './components/TrailScreen.svelte';
  import RecordScreen from './components/RecordScreen.svelte';
  import CutScreen from './components/CutScreen.svelte';
  import TripBanner from './components/TripBanner.svelte';
  import AreaScreen from './components/AreaScreen.svelte';
  import SettingsScreen from './components/SettingsScreen.svelte';
  import StartChoices from './components/StartChoices.svelte';
  import WaypointSheet from './components/WaypointSheet.svelte';
  import ImportSheet from './components/ImportSheet.svelte';
  import RecordingChip from './components/RecordingChip.svelte';

  const LABELS: Record<Tab, { label: string; icon: Snippet }> = {
    map: { label: 'Map', icon: mapIcon },
    activities: { label: 'Activities', icon: activitiesIcon },
    routes: { label: 'Routes', icon: routesIcon },
    maps: { label: 'Offline', icon: offlineIcon },
  };
  const tabs = $derived(TABS.map((id) => ({ id, domId: `tab-${id}`, controls: `view-${id}`, label: LABELS[id].label, icon: LABELS[id].icon })));
  const tabIndex = $derived(TABS.indexOf(ui.tab));
  const screen = $derived(ui.screen);

  $effect(() => applyTheme(app.settings.theme));
  // Battery Saver keeps to Dusk, the palette that costs an OLED screen least.
  $effect(() => setForceDark(app.settings.batterySaver));

  const overlayOpen = $derived(!!(ui.startChoices || ui.waypointDraft || ui.importing || ui.confirmRequest || ui.restoring) || screen?.kind === 'live' || screen?.kind === 'planner');

  let tabsHeight = $state(0);
  $effect(() => {
    if (tabsHeight) document.documentElement.style.setProperty('--tabs-h', `${tabsHeight}px`);
  });

  // Easter eggs (style.md §11.3): the Konami code, seven taps on the title,
  // and two more found along the way (a search, and the idle dock).
  let titleWord = $state<HTMLElement>();
  $effect(() =>
    konami(() => {
      play(titleWord, 'tada');
      cheer(null, { count: 90, spread: 1.3, glyphs: ['▲', '◆'] });
      hatch('konami', 'Trail magic: someone left snacks at the trailhead.');
    }),
  );
  function walkTitle() {
    play(titleWord, 'jelly');
    for (const [i, el] of [...document.querySelectorAll('.activity-row .line-shape, .route-row .line-shape')].slice(0, 24).entries()) setTimeout(() => play(el, 'wiggle'), 50 * i);
    hatch('title', 'Left, right, left, right. Seven steps and you’re off.');
  }
</script>

{#snippet mapIcon()}<Icon name="map" size={22} />{/snippet}
{#snippet activitiesIcon()}<Icon name="footprints" size={22} />{/snippet}
{#snippet routesIcon()}<Icon name="route" size={22} />{/snippet}
{#snippet offlineIcon()}<Icon name="layers" size={22} />{/snippet}

<!-- Battery Saver: no glows to draw. -->
{#if !app.settings.batterySaver}
  <div class="glow-layer" aria-hidden="true">
    <div class="glow glow-1"></div>
    <div class="glow glow-2"></div>
    <div class="glow glow-3"></div>
  </div>
{/if}

<div class="container dd-screen" class:is-full={screen?.kind === 'live' || screen?.kind === 'planner' || screen?.kind === 'area'} class:is-map={!screen && ui.tab === 'map' && app.status === 'ready'}>
  {#if app.status === 'loading'}
    <p class="visually-hidden" role="status">Loading</p>
  {:else if app.status === 'failed'}
    <p class="notice is-error" role="alert" id="storageNotice">
      Footprint can’t reach its storage on this device, so nothing can be kept. If the browser is in private mode, open Footprint in a normal window.
    </p>
  {:else if screen}
    {#key screen}
      {#if screen.kind === 'settings'}
        <SettingsScreen />
      {:else if screen.kind === 'live'}
        <LiveScreen />
      {:else if screen.kind === 'activity'}
        <ActivityScreen id={screen.id} fresh={!!screen.fresh} />
      {:else if screen.kind === 'route'}
        <RouteScreen id={screen.id} />
      {:else if screen.kind === 'planner'}
        <PlannerScreen routeId={screen.routeId ?? null} />
      {:else if screen.kind === 'area'}
        <AreaScreen />
      {:else if screen.kind === 'discover'}
        <DiscoverScreen />
      {:else if screen.kind === 'trail'}
        <TrailScreen id={screen.id} />
      {:else if screen.kind === 'record'}
        <RecordScreen />
      {:else if screen.kind === 'cut'}
        <CutScreen id={screen.id} mode={screen.mode} />
      {/if}
    {/key}
  {:else}
    {#if ui.tab === 'map'}
      <!-- Map-first: the Map section's header is one slim row, so the map has the height. -->
      <header class="screen-header map-header">
        <h1 class="screen-header-title" use:secretTaps={{ count: 7, onunlock: walkTitle }}><em class="title-word" bind:this={titleWord}>Footprint</em></h1>
        <div class="screen-header-actions">
          <button type="button" class="btn-icon" id="openSettings" aria-label="Settings" title="Settings" onclick={() => ui.open({ kind: 'settings' })}>
            <Icon name="settings" size={20} />
          </button>
        </div>
      </header>
    {:else}
      <header class="site-header">
        <div class="site-title">
          <p class="eyebrow">{eyebrowDate()}</p>
          <h1 class="t-section-heading" use:secretTaps={{ count: 7, onunlock: walkTitle }}><em class="title-word" bind:this={titleWord}>Footprint</em></h1>
        </div>
        <div class="screen-header-actions">
          <button type="button" class="btn-icon" id="openSettings" aria-label="Settings" title="Settings" onclick={() => ui.open({ kind: 'settings' })}>
            <Icon name="settings" size={20} />
          </button>
        </div>
      </header>
    {/if}

    <nav class="app-tabs tab-bar-sticky" use:markStuck bind:clientHeight={tabsHeight}>
      <IconTabs {tabs} value={ui.tab} label="Sections" onselect={(id) => ui.go(id as Tab)} />
      {#if recorder.active}<RecordingChip />{/if}
    </nav>

    <main>
      <TripBanner />
      <div use:axisStage={tabIndex} class="tab-stage">
        {#if ui.tab === 'map'}
          <MapTab />
        {:else if ui.tab === 'activities'}
          <ActivitiesTab />
        {:else if ui.tab === 'routes'}
          <RoutesTab />
        {:else if ui.tab === 'maps'}
          <MapsTab />
        {/if}
      </div>
    </main>
  {/if}
</div>

{#if app.status === 'ready'}
  {#if ui.startChoices}<StartChoices />{/if}
  {#if ui.waypointDraft}<WaypointSheet draft={ui.waypointDraft} />{/if}
  {#if ui.importing}<ImportSheet file={ui.importing} />{/if}
{/if}

{#if ui.confirmRequest}
  {@const request = ui.confirmRequest}
  <Modal title={request.title} closeLabel="Close" onclose={() => request.resolve(false)}>
    <p class="t-body-small">{request.message}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => request.resolve(false)}>Cancel</button>
      <button type="button" class="btn {request.danger ? 'btn-danger' : 'btn-primary'}" id="confirmAction" onclick={() => request.resolve(true)}>{request.action}</button>
    </div>
  </Modal>
{/if}

{#if app.status === 'loading'}
  <div class="view-loading"><LoadingIndicator label="Loading" /></div>
{/if}

<!-- Left alone a while, a trail of steps to play with (style.md §11.3); never while recording or planning. -->
<IdleDock label="Footsteps" disabled={overlayOpen || recorder.active}><IdleSteps /></IdleDock>

<Toast toast={ui.toast} onpause={() => ui.pauseToast()} onresume={() => ui.resumeToast()} onaction={() => ui.actOnToast()} />
