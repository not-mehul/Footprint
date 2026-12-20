<script lang="ts">
  // A line's shape as a small drawing, for list rows (style.md §7.2): the
  // line in its colour, a dot where it starts, fitted to a square. Inline SVG
  // with token colours, so it follows the theme and costs no map.
  interface Props {
    /** [lon, lat] points. */
    coords: readonly (readonly [number, number, ...number[]])[];
    /** Route lines are sage, activities amber, as on the map. */
    kind?: 'route' | 'track';
    size?: number;
    /** Trace the line in, start to finish (the first time a list is shown). */
    trace?: boolean;
  }

  let { coords, kind = 'track', size = 48, trace = false }: Props = $props();

  const PAD = 6;
  const drawn = $derived.by(() => {
    if (coords.length < 2) return null;
    // Equirectangular at the line's latitude: true enough for a thumbnail.
    const k = Math.cos((coords[0]![1] * Math.PI) / 180);
    const xs = coords.map((c) => c[0] * k);
    const ys = coords.map((c) => -c[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = (size - PAD * 2) / Math.max(x1 - x0, y1 - y0, 1e-9);
    const ox = PAD + (size - PAD * 2 - (x1 - x0) * scale) / 2;
    const oy = PAD + (size - PAD * 2 - (y1 - y0) * scale) / 2;
    const pts = xs.map((x, i) => [ox + (x - x0) * scale, oy + (ys[i]! - y0) * scale] as const);
    return { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(''), start: pts[0]! };
  });
</script>

<span class="line-shape is-{kind}" class:is-tracing={trace} style:width="{size}px" style:height="{size}px" aria-hidden="true">
  {#if drawn}
    <svg viewBox="0 0 {size} {size}" width={size} height={size}>
      <path d={drawn.d} pathLength="1" />
      <circle cx={drawn.start[0]} cy={drawn.start[1]} r="2.6" />
    </svg>
  {/if}
</span>

<style>
  .line-shape {
    display: inline-flex;
    flex-shrink: 0;
    border: 1px solid var(--border-faint);
    border-radius: var(--corner-sm);
    background: var(--map-land);
    overflow: hidden;
  }
  path {
    fill: none;
    stroke: var(--map-route);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .is-route path {
    stroke: var(--accent-sage);
  }
  circle {
    fill: var(--accent-sage);
    stroke: var(--map-land);
    stroke-width: 1.2;
  }
  .is-route circle {
    fill: var(--map-route);
  }
  /* Traced in from the start dot, after its row has risen (.dd-stagger sets --dd-i on the row). */
  @media (prefers-reduced-motion: no-preference) {
    .is-tracing path {
      stroke-dasharray: 1 1;
      animation: trace 900ms var(--ease-standard) both;
      animation-delay: calc(min(var(--dd-i, 0), 12) * 35ms + 120ms);
    }
    .is-tracing circle {
      transform-box: fill-box;
      transform-origin: center;
      animation: start-dot var(--spring-spatial-fast-dur) var(--spring-spatial-fast) both;
      animation-delay: calc(min(var(--dd-i, 0), 12) * 35ms);
    }
  }
  @keyframes trace {
    from {
      stroke-dashoffset: 1;
    }
    to {
      stroke-dashoffset: 0;
    }
  }
  @keyframes start-dot {
    from {
      transform: scale(0);
    }
  }
</style>
