<script lang="ts">
  // Your record: a year's totals (or all time's), the months (or years)
  // they fell in, and records, for runs, hikes or both. Each record opens
  // the activity it came from.
  import { countUp, fitSegments } from 'dusk-dawn';
  import { arrival } from '../state/motion.svelte';
  import type { Session } from '../domain/model';
  import { byMonth, byYear, records, totals, type TypeFilter } from '../domain/record';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatDay, formatDuration, formatDurationWords } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { fillBests } from '../state/record';
  import { ui } from '../state/ui.svelte';
  import DistanceBars from './DistanceBars.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  const thisYear = new Date().getFullYear();
  let year = $state<number | null>(thisYear);
  let type = $state<TypeFilter>(app.settings.activityFilter);
  const units = $derived(app.settings.units);

  // Runs' best 5 km and 10 km, worked out the first time they're wanted.
  $effect(() => {
    void fillBests(app.sessions);
  });

  /** The years with something in them, newest first, this year always. */
  const years = $derived([...new Set([thisYear, ...app.sessions.map((s) => new Date(s.startTime).getFullYear())])].sort((a, b) => b - a));
  const sum = $derived(totals(app.sessions, type, year));
  const best = $derived(records(app.sessions, type, year));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const bars = $derived(
    year !== null
      ? byMonth(app.sessions, year, type).map((m, i) => ({ key: `${i}`, short: MONTHS[i]!.slice(0, 1), long: new Date(year!, i, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), meters: m }))
      : byYear(app.sessions, type).map((y) => ({ key: `${y.year}`, short: `’${String(y.year).slice(2)}`, long: `${y.year}`, meters: y.meters })),
  );
  const TYPES = [
    { id: 'all', label: 'All' },
    { id: 'run', label: 'Runs' },
    { id: 'hike', label: 'Hikes' },
  ] as const;
  const what = $derived(type === 'run' ? 'runs' : type === 'hike' ? 'hikes' : 'activities');
  const showRunBests = $derived(type !== 'hike');

  const open = (s: Session) => ui.open({ kind: 'activity', id: s.id });
  // The records settle in, the first time they're shown.
  const arrive = arrival('records');
</script>

<ScreenHeader title="Your record" onback={() => ui.close()} />

<main class="stack record">
  <div class="chip-row record-years" role="radiogroup" aria-label="When">
    {#each years as y (y)}
      <button type="button" class="chip" role="radio" aria-checked={year === y} onclick={() => (year = y)}>{y === thisYear ? 'This year' : y}</button>
    {/each}
    <button type="button" class="chip" role="radio" id="allTime" aria-checked={year === null} onclick={() => (year = null)}>All time</button>
  </div>
  <div class="segmented full" role="radiogroup" aria-label="Which" use:fitSegments>
    {#each TYPES as t (t.id)}
      <button type="button" role="radio" aria-checked={type === t.id} onclick={() => (type = t.id)}>{t.label}</button>
    {/each}
  </div>

  <StatGrid columns={2} label="Totals">
    <StatTile size="hero" wide label={year === null ? 'All time' : year === thisYear ? 'This year' : `${year}`} unit={distanceUnit(units)}>
      <span id="recordDistance" use:countUp={{ value: sum.distance, format: (m) => distanceValue(m, units) }}>{distanceValue(sum.distance, units)}</span>
    </StatTile>
    <StatTile label={sum.count === 1 ? what.replace(/s$/, '') : what} value={`${sum.count}`} id="recordCount" />
    <StatTile label="Moving" value={formatDurationWords(sum.movingMs)} />
    <StatTile label="Climb" unit={elevationUnit(units)} value={elevationValue(sum.climb, units)} wide />
  </StatGrid>

  {#if sum.count > 0}
    <h2 class="t-section-label section-label">{year === null ? 'By year' : 'By month'}</h2>
    <div class="panel">
      <DistanceBars {bars} {units} label={year === null ? `Distance by year, ${what}` : `Distance by month in ${year}, ${what}`} />
    </div>

    <h2 class="t-section-label section-label">Records</h2>
    <ul class="panel menu-list records" class:dd-stagger={arrive.on} id="records">
      {#if best.longest}
        <li>
          <button type="button" class="menu-row" onclick={() => open(best.longest!)}>
            <Icon name="ruler" size={20} />
            <span class="menu-row-text">Longest<span class="t-hint pin-note">{best.longest.name} · {formatDay(best.longest.startTime)}</span></span>
            <span class="menu-row-value tabular">{distanceValue(best.longest.totalDistanceMeters, units)} {distanceUnit(units)}</span>
          </button>
        </li>
      {/if}
      {#if best.mostClimb}
        <li>
          <button type="button" class="menu-row" onclick={() => open(best.mostClimb!)}>
            <Icon name="mountain" size={20} />
            <span class="menu-row-text">Most climb<span class="t-hint pin-note">{best.mostClimb.name} · {formatDay(best.mostClimb.startTime)}</span></span>
            <span class="menu-row-value tabular">+{elevationValue(best.mostClimb.elevationGainMeters, units)} {elevationUnit(units)}</span>
          </button>
        </li>
      {/if}
      {#if showRunBests}
        {#each [['5000', '5 km'], ['10000', '10 km']] as const as [key, words] (key)}
          {@const f = best.fastest[key]}
          <li>
            {#if f}
              <button type="button" class="menu-row" data-best={key} onclick={() => open(f.session)}>
                <Icon name="timer" size={20} />
                <span class="menu-row-text">Fastest {words}<span class="t-hint pin-note">{f.session.name} · {formatDay(f.session.startTime)}</span></span>
                <span class="menu-row-value tabular">{formatDuration(f.ms)}</span>
              </button>
            {:else}
              <p class="menu-row record-none" data-best={key}>
                <Icon name="timer" size={20} />
                <span class="menu-row-text">Fastest {words}<span class="t-hint pin-note">A run of {words} or more sets it.</span></span>
              </p>
            {/if}
          </li>
        {/each}
      {/if}
    </ul>
  {:else}
    <div class="empty-match"><p class="empty-text">No {what} {year === null ? 'yet' : `in ${year}`}.</p></div>
  {/if}
</main>
