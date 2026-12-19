<script lang="ts">
  // The elevation profile: height over distance, filled underneath, with
  // the lowest and highest points labelled and, while recording, a dot
  // where the walker is. Drawn in SVG with token colours from CSS, so it
  // follows the theme by itself (style.md §10). With onscrub, a finger (or
  // the arrow keys) runs along it, reading out distance and height, and the
  // screen shows the same spot on its map.
  import { thinProfile } from '../domain/stats';
  import { distanceValue, distanceUnit, elevationValue, elevationUnit, type Units } from '../domain/units';

  interface Props {
    /** [metres along, metres high] */
    profile: readonly [number, number][];
    units: Units;
    /** A dot at this distance (the walker, or a point being looked at). */
    at?: number | null;
    /** How far the route goes, when the profile is still being drawn. */
    total?: number | null;
    /** The part already walked, up to this distance, drawn stronger. */
    done?: number | null;
    label: string;
    compact?: boolean;
    /** Called with the distance under the finger, and null when it lifts. */
    onscrub?: (d: number | null) => void;
  }

  let { profile, units, at = null, total = null, done = null, label, compact = false, onscrub }: Props = $props();
  let scrub = $state<number | null>(null);

  // Each chart's clip needs its own id.
  const clipId = `chart-done-${Math.random().toString(36).slice(2, 9)}`;

  const W = 600;
  const H = $derived(compact ? 90 : 160);
  const PAD = { top: 12, bottom: 18, left: 0, right: 0 };

  const points = $derived(thinProfile(profile, 300));
  const span = $derived.by(() => {
    if (!points.length) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const [, e] of points) {
      if (e < lo) lo = e;
      if (e > hi) hi = e;
    }
    // At least 30 m of height, so a flat run doesn't look like a mountain range.
    const pad = Math.max(0, 30 - (hi - lo)) / 2;
    return { lo: lo - pad, hi: hi + pad, minE: lo, maxE: hi, length: Math.max(total ?? 0, points[points.length - 1]![0], 1) };
  });

  const x = (d: number) => PAD.left + (d / span!.length) * (W - PAD.left - PAD.right);
  const y = (e: number) => PAD.top + (1 - (e - span!.lo) / (span!.hi - span!.lo || 1)) * (H - PAD.top - PAD.bottom);

  const path = $derived(span && points.length > 1 ? points.map(([d, e], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)},${y(e).toFixed(1)}`).join('') : '');
  const area = $derived(path ? `${path}L${x(points[points.length - 1]![0]).toFixed(1)},${H - PAD.bottom}L${x(points[0]![0]).toFixed(1)},${H - PAD.bottom}Z` : '');

  /** Height at a distance, by linear interpolation. */
  function heightAt(d: number): number | null {
    if (!points.length) return null;
    for (let i = 1; i < points.length; i++) {
      const [d1, e1] = points[i]!;
      const [d0, e0] = points[i - 1]!;
      if (d1 >= d) return d1 === d0 ? e1 : e0 + ((e1 - e0) * (d - d0)) / (d1 - d0);
    }
    return points[points.length - 1]![1];
  }
  const shown = $derived(scrub ?? at);
  const dot = $derived(shown !== null && span ? { cx: x(Math.min(shown, span.length)), cy: y(heightAt(shown) ?? span.minE) } : null);
  const readout = $derived(scrub !== null && span ? `${distanceValue(scrub, units)} ${distanceUnit(units)} · ${elevationValue(heightAt(scrub) ?? span.minE, units)} ${elevationUnit(units)}` : null);

  let figure = $state<HTMLElement>();
  function setScrub(d: number | null) {
    scrub = d;
    onscrub?.(d);
  }
  function fromPointer(e: PointerEvent) {
    if (!span || !figure) return;
    const r = figure.getBoundingClientRect();
    setScrub(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * span.length);
  }
  function down(e: PointerEvent) {
    if (!onscrub) return;
    figure?.setPointerCapture?.(e.pointerId);
    fromPointer(e);
  }
  function move(e: PointerEvent) {
    if (!onscrub) return;
    // A mouse reads as it hovers; a finger only while it's down.
    if (e.pointerType === 'mouse' || scrub !== null) fromPointer(e);
  }
  function up(e: PointerEvent) {
    if (onscrub && e.pointerType !== 'mouse') setScrub(null);
  }
  function key(e: KeyboardEvent) {
    if (!onscrub || !span) return;
    const step = span.length / 50;
    const now = scrub ?? 0;
    if (e.key === 'ArrowRight') setScrub(Math.min(span.length, now + step));
    else if (e.key === 'ArrowLeft') setScrub(Math.max(0, now - step));
    else if (e.key === 'Home') setScrub(0);
    else if (e.key === 'End') setScrub(span.length);
    else if (e.key === 'Escape') setScrub(null);
    else return;
    e.preventDefault();
  }
</script>

{#if span && points.length > 1}
  <!-- A slider when it can be scrubbed, a plain figure otherwise. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <figure
    class="elevation-chart"
    class:is-compact={compact}
    class:has-done={done !== null && done > 0}
    class:is-scrubbable={!!onscrub}
    bind:this={figure}
    tabindex={onscrub ? 0 : undefined}
    role={onscrub ? 'slider' : undefined}
    aria-label={onscrub ? `${label}. Use the arrow keys to move along it.` : undefined}
    aria-valuemin={onscrub ? 0 : undefined}
    aria-valuemax={onscrub ? Math.round(span.length) : undefined}
    aria-valuenow={onscrub ? Math.round(scrub ?? 0) : undefined}
    aria-valuetext={onscrub ? (readout ?? 'Start') : undefined}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onpointerleave={(e) => {
      if (onscrub && e.pointerType === 'mouse') setScrub(null);
    }}
    onkeydown={key}
    onblur={() => {
      if (onscrub && scrub !== null) setScrub(null);
    }}
  >
    <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label="{label}: from {elevationValue(span.minE, units)} to {elevationValue(span.maxE, units)} {elevationUnit(units)} over {distanceValue(span.length, units)} {distanceUnit(units)}">
      <line class="chart-grid" x1="0" x2={W} y1={y(span.maxE)} y2={y(span.maxE)} vector-effect="non-scaling-stroke" />
      <line class="chart-grid" x1="0" x2={W} y1={y(span.minE)} y2={y(span.minE)} vector-effect="non-scaling-stroke" />
      <path class="chart-area" d={area} />
      <path class="chart-line" d={path} vector-effect="non-scaling-stroke" />
      {#if done !== null && done > 0}
        <clipPath id={clipId}><rect x="0" y="0" width={x(Math.min(done, span.length))} height={H} /></clipPath>
        <g clip-path="url(#{clipId})">
          <path class="chart-area is-done" d={area} />
          <path class="chart-line is-done" d={path} vector-effect="non-scaling-stroke" />
        </g>
      {/if}
      {#if dot}
        <line class="chart-cursor" x1={dot.cx} x2={dot.cx} y1={PAD.top} y2={H - PAD.bottom} vector-effect="non-scaling-stroke" />
      {/if}
    </svg>
    {#if dot}
      <span class="chart-dot" style:left="{(dot.cx / W) * 100}%" style:top="{(dot.cy / H) * 100}%" aria-hidden="true"></span>
    {/if}
    {#if readout && dot}
      <span class="chart-readout t-data-small" class:is-right={dot.cx > W * 0.6} style:left="{(dot.cx / W) * 100}%" role="status">{readout}</span>
    {/if}
    <span class="chart-label is-top t-data-small">{elevationValue(span.maxE, units)} {elevationUnit(units)}</span>
    <span class="chart-label is-bottom t-data-small">{elevationValue(span.minE, units)} {elevationUnit(units)}</span>
    <span class="chart-label is-end t-data-small">{distanceValue(span.length, units)} {distanceUnit(units)}</span>
  </figure>
{:else}
  <p class="elevation-empty t-hint">{compact ? 'The profile draws as you climb.' : 'No heights were recorded for this one.'}</p>
{/if}
