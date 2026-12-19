<script lang="ts">
  // Trimming or splitting an activity: sliders along its points, the part
  // kept drawn in the track colour over the whole line, and the figures it
  // would have. Trim leaves off the start and the end (the walk to the car);
  // split cuts it in two where the slider stands.
  import { getSession, sessionPoints } from '../db/store';
  import { boundsOf, cumulativeDistances } from '../domain/geo';
  import type { Session, TrackPoint } from '../domain/model';
  import { MAX_ACCURACY_M } from '../domain/stats';
  import { distanceUnit, distanceValue, formatClock, formatDuration } from '../domain/units';
  import { lines, point } from '../map/geojson';
  import { app } from '../state/app.svelte';
  import { splitActivity, trimActivity } from '../state/record';
  import { ui } from '../state/ui.svelte';
  import MapView from './map/MapView.svelte';
  import ActionBar from './ui/ActionBar.svelte';
  import Icon from './ui/Icon.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';

  let { id, mode }: { id: string; mode: 'trim' | 'split' } = $props();

  let session = $state.raw<Session | null>(null);
  let points = $state.raw<TrackPoint[]>([]);
  let from = $state(0);
  let to = $state(0);
  let at = $state(0);
  let saving = $state(false);

  $effect(() => {
    void Promise.all([getSession(id), sessionPoints(id)]).then(([s, p]) => {
      session = s ?? null;
      points = p;
      from = 0;
      to = Math.max(0, p.length - 1);
      at = Math.floor(p.length / 2);
    });
  });

  const units = $derived(app.settings.units);
  const last = $derived(Math.max(0, points.length - 1));
  /** Lines of a stretch of points, split at pauses, poor fixes left out. */
  function stretch(a: number, b: number): [number, number][][] {
    const out: [number, number][][] = [];
    let seg = -1;
    for (const p of points.slice(a, b + 1)) {
      if (p.accuracyMeters > MAX_ACCURACY_M) continue;
      if (p.segment !== seg) {
        out.push([]);
        seg = p.segment;
      }
      out[out.length - 1]!.push([p.longitude, p.latitude]);
    }
    return out;
  }
  const whole = $derived(stretch(0, last));
  const kept = $derived(mode === 'trim' ? stretch(from, to) : stretch(0, at));
  const fit = $derived(boundsOf(whole.flat()));
  const marks = $derived.by(() => {
    const idx = mode === 'trim' ? [from, to] : [at];
    return { type: 'FeatureCollection' as const, features: idx.flatMap((i) => (points[i] ? point(points[i]!.longitude, points[i]!.latitude).features : [])) };
  });

  const lengthOf = (parts: [number, number][][]) => parts.reduce((a, l) => a + (cumulativeDistances(l).at(-1) ?? 0), 0);
  const timeAt = (i: number) => points[i]?.timestamp ?? 0;
  const keptMeters = $derived(lengthOf(kept));
  const restMeters = $derived(mode === 'split' ? lengthOf(stretch(at, last)) : 0);

  async function save() {
    if (saving) return;
    saving = true;
    try {
      if (mode === 'trim') {
        await trimActivity(id, from, to);
        ui.close();
      } else {
        const second = await splitActivity(id, at);
        ui.close();
        if (second) ui.open({ kind: 'activity', id: second }, true);
      }
    } finally {
      saving = false;
    }
  }
</script>

<ScreenHeader title={mode === 'trim' ? 'Trim' : 'Split in two'} onback={() => ui.close()} />

{#if session && points.length > 2}
  <div class="cut">
    <div class="cut-map">
      <MapView label="Map of {session.name}" overlays={{ route: lines(whole), track: lines(kept), cursor: marks }} {fit} still ends="none" />
    </div>

    {#if mode === 'trim'}
      <label class="field">
        <span class="t-field-label">Start at <span class="tabular">{formatClock(timeAt(from))}</span></span>
        <input class="range" id="trimFrom" type="range" min="0" max={last} step="1" value={from} aria-valuetext={formatClock(timeAt(from))} oninput={(e) => (from = Math.min(Number(e.currentTarget.value), to - 1))} />
      </label>
      <label class="field">
        <span class="t-field-label">End at <span class="tabular">{formatClock(timeAt(to))}</span></span>
        <input class="range" id="trimTo" type="range" min="0" max={last} step="1" value={to} aria-valuetext={formatClock(timeAt(to))} oninput={(e) => (to = Math.max(Number(e.currentTarget.value), from + 1))} />
      </label>
    {:else}
      <label class="field">
        <span class="t-field-label">Split at <span class="tabular">{formatClock(timeAt(at))}</span></span>
        <input class="range" id="splitAt" type="range" min="1" max={last - 1} step="1" value={at} aria-valuetext={formatClock(timeAt(at))} oninput={(e) => (at = Number(e.currentTarget.value))} />
      </label>
    {/if}

    <ActionBar>
      {#snippet summary()}
        <div class="plan-summary">
          {#if mode === 'trim'}
            <span class="t-stat" id="cutDistance">{distanceValue(keptMeters, units)} <span class="t-data-small">{distanceUnit(units)}</span></span>
            <span class="t-data-small">{formatDuration(timeAt(to) - timeAt(from))} of {formatDuration(timeAt(last) - timeAt(0))}</span>
          {:else}
            <span class="t-stat" id="cutDistance">{distanceValue(keptMeters, units)} + {distanceValue(restMeters, units)} <span class="t-data-small">{distanceUnit(units)}</span></span>
            <span class="t-data-small">Two activities, the pins and photos staying with the first</span>
          {/if}
        </div>
      {/snippet}
      <button type="button" class="btn btn-primary" id="saveCut" disabled={saving || (mode === 'trim' && from === 0 && to === last)} onclick={save}>
        <Icon name={mode === 'trim' ? 'check' : 'squareDashed'} size={18} />{mode === 'trim' ? 'Trim' : 'Split'}
      </button>
    </ActionBar>
  </div>
{/if}
