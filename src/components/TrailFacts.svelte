<script lang="ts">
  // What a route is like, at a glance: loop or out and back, how hard (by
  // a published rule, with its working), its highest point and steepest
  // stretch, and what it goes along (path, track, road), from the map's
  // tiles when they're on the phone.
  import type { Coord } from '../domain/model';
  import { DIFFICULTY_WORDS, GROUND_WORDS, GROUNDS, ROUTE_TYPE_WORDS, difficulty, highest, routeType, steepest, wayMix, type WayMix } from '../domain/trail';
  import { formatElevation, shortDistance, type Units } from '../domain/units';
  import { routeWays } from '../map/trails';

  interface Props {
    coords: readonly Coord[];
    /** [metres along, height] */
    profile: readonly [number, number][];
    distanceM: number;
    climbM: number;
    units: Units;
  }

  let { coords, profile, distanceM, climbM, units }: Props = $props();

  const hasHeights = $derived(profile.length > 1);
  const kind = $derived(routeType(coords));
  const grade = $derived(hasHeights ? difficulty(distanceM, climbM) : null);
  const top = $derived(hasHeights ? highest(profile) : null);
  const steep = $derived(hasHeights ? steepest(profile) : null);
  const feet = $derived(Math.round(climbM * 3.28084));
  const miles = $derived((distanceM / 1609.344).toFixed(1));

  let mix = $state.raw<WayMix | null>(null);
  let mixState = $state<'loading' | 'none' | 'ready'>('loading');
  $effect(() => {
    const line = coords;
    const abort = new AbortController();
    mixState = 'loading';
    void routeWays(line, abort.signal)
      .then((ways) => {
        if (abort.signal.aborted) return;
        mix = ways ? wayMix(line, ways) : null;
        mixState = mix ? 'ready' : 'none';
      })
      .catch(() => {
        if (!abort.signal.aborted) mixState = 'none';
      });
    return () => abort.abort();
  });
  const total = $derived(mix ? GROUNDS.reduce((s, g) => s + mix!.metres[g], 0) : 0);
  const parts = $derived(mix && total ? GROUNDS.filter((g) => mix!.metres[g] / total >= 0.01).map((g) => ({ g, share: mix!.metres[g] / total })) : []);
  const surface = $derived.by(() => {
    if (!mix || !total) return null;
    const known = mix.paved + mix.unpaved;
    if (known < total * 0.3) return null;
    const share = mix.unpaved / known;
    return share >= 0.8 ? 'Mostly unpaved' : share <= 0.2 ? 'Mostly paved' : 'Partly paved';
  });
  const pct = (v: number) => `${Math.round(v * 100)}%`;
</script>

<dl class="panel trail-facts" id="trailFacts">
  <div class="trail-fact">
    <dt class="t-body-small">Route type</dt>
    <dd class="t-data" id="routeType">{ROUTE_TYPE_WORDS[kind]}</dd>
  </div>
  {#if grade}
    <div class="trail-fact is-wrapped">
      <dt class="t-body-small">Difficulty</dt>
      <dd class="t-data"><span class="difficulty-chip is-{grade.level}" id="difficulty">{DIFFICULTY_WORDS[grade.level]}</span></dd>
      <dd class="t-hint difficulty-rule">
        √(2 × {feet.toLocaleString('en')} ft climbed × {miles} miles) = {grade.score}. The US National Park Service’s Shenandoah rule: under 50 is easy, up to 150 moderate, above that hard. It counts distance and climb, not the ground or the weather.
      </dd>
    </div>
  {/if}
  {#if top}
    <div class="trail-fact">
      <dt class="t-body-small">Highest point</dt>
      <dd class="t-data">{formatElevation(top.height, units)} <span class="t-data-small">at {shortDistance(top.at, units)}</span></dd>
    </div>
  {/if}
  {#if steep && steep.grade > 0.02}
    <div class="trail-fact">
      <dt class="t-body-small">Steepest climb</dt>
      <dd class="t-data" id="steepest">{Math.round(steep.grade * 100)}% <span class="t-data-small">for 100 m at {shortDistance(steep.from, units)}</span></dd>
    </div>
  {/if}
  <div class="ground">
    <dt class="t-body-small">What it goes along</dt>
    {#if mixState === 'ready' && parts.length}
      <dd>
        <div class="ground-bar" role="img" aria-label={parts.map((p) => `${GROUND_WORDS[p.g]} ${pct(p.share)}`).join(', ')}>
          {#each parts as p (p.g)}<span class="is-{p.g}" style:width={pct(p.share)}></span>{/each}
        </div>
        <div class="ground-legend t-data-small" id="groundLegend">
          {#each parts as p (p.g)}<span><i class="is-{p.g}"></i>{GROUND_WORDS[p.g]} {pct(p.share)}</span>{/each}
          {#if surface}<span>{surface}</span>{/if}
        </div>
      </dd>
    {:else}
      <dd class="t-hint">{mixState === 'loading' ? 'Reading the map…' : 'Download the map along it to see its paths, tracks and roads.'}</dd>
    {/if}
  </div>
</dl>
