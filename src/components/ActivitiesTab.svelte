<script lang="ts">
  // Every run and hike kept, newest first: this week's totals, a filter
  // (All · Runs · Hikes) and a search; each row opens its summary.
  import { arrival } from '../state/motion.svelte';
  import { fitSegments, matchesQuery, searchKeys } from 'dusk-dawn';
  import type { Session } from '../domain/model';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatClock, formatDay, formatDurationWords, weekStart } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { hatch } from '../state/delight';
  import { ui } from '../state/ui.svelte';
  import { fillShapes } from '../state/shapes';
  import StartFab from './StartFab.svelte';
  import Icon from './ui/Icon.svelte';
  import LineShape from './ui/LineShape.svelte';
  import WalkingSteps from './ui/WalkingSteps.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  let query = $state('');
  const filter = $derived(app.settings.activityFilter);
  const units = $derived(app.settings.units);
  const shown = $derived(app.sessions.filter((s) => (filter === 'all' || s.type === filter) && matchesQuery(query, s.name, s.note, s.type)));

  const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'run', label: 'Runs' },
    { id: 'hike', label: 'Hikes' },
  ] as const;

  /** Monday 00:00 this week. */
  const monday = weekStart();
  const week = $derived(app.sessions.filter((s) => s.startTime >= monday && (filter === 'all' || s.type === filter)));
  const weekTotals = $derived({
    distance: week.reduce((a, s) => a + s.totalDistanceMeters, 0),
    time: week.reduce((a, s) => a + s.movingTimeMs, 0),
    climb: week.reduce((a, s) => a + s.elevationGainMeters, 0),
  });

  // Thumbnails for activities that don't have one yet.
  $effect(() => {
    void fillShapes(app.sessions);
  });

  // The third egg: there are no yetis in the activities. Or are there?
  $effect(() => {
    if (/^\s*yeti\s*$/i.test(query)) hatch('yeti', 'No yetis recorded. Yet. Keep looking up.');
  });

  /** Groups by month, for the sticky headings. */
  const groups = $derived.by(() => {
    const out: { key: string; label: string; items: Session[] }[] = [];
    for (const s of shown) {
      const d = new Date(s.startTime);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let g = out[out.length - 1];
      if (g?.key !== key) {
        g = { key, label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), items: [] };
        out.push(g);
      }
      g.items.push(s);
    }
    return out;
  });
  // The list settles in, and each line traces itself, the first time it's shown.
  const arrive = arrival('activities');
</script>

<div id="view-activities" role="tabpanel" aria-labelledby="tab-activities">
  {#if app.sessions.length === 0}
    <div class="empty-state" id="activitiesEmpty">
      <WalkingSteps />
      <p class="empty-title">No activities yet</p>
      <p class="empty-text">Runs and hikes you record show up here, with their map, climb and splits.</p>
      <button type="button" class="btn btn-secondary" onclick={() => (ui.startChoices = true)}>Record the first</button>
    </div>
  {:else}
    <StatGrid columns={3} label="This week" class="week-totals">
      <StatTile label="This week" unit={distanceUnit(units)} value={distanceValue(weekTotals.distance, units)} />
      <StatTile label="Moving" value={formatDurationWords(weekTotals.time)} />
      <StatTile label="Climb" unit={elevationUnit(units)} value={elevationValue(weekTotals.climb, units)} />
    </StatGrid>
    <ul class="panel menu-list record-link">
      <li>
        <button type="button" class="menu-row" id="openRecord" onclick={() => ui.open({ kind: 'record' })}>
          <Icon name="trendingUp" size={20} /><span class="menu-row-text">Your record<span class="t-hint pin-note">The year and all time, by month, and your bests</span></span><Icon name="chevronRight" size={18} />
        </button>
      </li>
    </ul>

    <div class="list-tools">
      <div class="segmented full" role="radiogroup" aria-label="Show" use:fitSegments>
        {#each FILTERS as f (f.id)}
          <button type="button" role="radio" aria-checked={filter === f.id} onclick={() => void app.set({ activityFilter: f.id })}>{f.label}</button>
        {/each}
      </div>
      <label class="search-field">
        <Icon name="search" />
        <input class="input" type="search" id="activitySearch" placeholder="Search activities" aria-label="Search activities" bind:value={query} use:searchKeys={{ onclear: () => (query = '') }} />
      </label>
    </div>

    {#if shown.length === 0}
      <div class="empty-match">
        <p class="empty-text">Nothing matches “{query}”.</p>
      </div>
    {/if}

    {#each groups as g, gi (g.key)}
      <h2 class="list-head is-sticky"><Icon name="calendar" size={14} />{g.label}<span class="list-count">{g.items.length}</span></h2>
      <ul class="row-list" class:dd-stagger={arrive.on && gi === 0}>
        {#each g.items as s (s.id)}
          <li>
            <button type="button" class="list-row activity-row dd-pressable" data-id={s.id} onclick={() => ui.open({ kind: 'activity', id: s.id })}>
              <LineShape coords={s.shape ?? []} trace={arrive.on} />
              <span class="row-text">
                <span class="row-title">{s.name}</span>
                <span class="row-meta row-date t-data-small">{formatDay(s.startTime)} · {formatClock(s.startTime)}</span>
                <span class="row-meta row-detail t-data-small">
                  <Icon name={s.type === 'run' ? 'activity' : 'mountain'} size={13} />{s.type === 'run' ? 'Run' : 'Hike'} · {formatDurationWords(s.movingTimeMs)}{s.elevationGainMeters >= 1 ? ` · +${elevationValue(s.elevationGainMeters, units)} ${elevationUnit(units)}` : ''}
                </span>
              </span>
              <span class="row-figure"><span class="t-data">{distanceValue(s.totalDistanceMeters, units)}</span> <span class="t-data-small">{distanceUnit(units)}</span></span>
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  {/if}
</div>

<StartFab />
