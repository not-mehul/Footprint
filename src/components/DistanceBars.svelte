<script lang="ts">
  // Distance by month (or by year): one series, so one colour and no legend.
  // A bar under the pointer or the focus says its figure in the readout; a
  // table of the same figures is there for screen readers.
  import { distanceUnit, distanceValue, type Units } from '../domain/units';

  let { bars, units, label }: { bars: { key: string; short: string; long: string; meters: number }[]; units: Units; label: string } = $props();

  const top = $derived(Math.max(1, ...bars.map((b) => b.meters)));
  const total = $derived(bars.reduce((a, b) => a + b.meters, 0));
  let active = $state<number | null>(null);
  const shown = $derived(active !== null ? bars[active] : null);
  const unit = $derived(distanceUnit(units));
</script>

<figure class="bars" aria-label={label}>
  <p class="bars-readout t-data-small" aria-hidden="true">
    {#if shown}{shown.long} · <span class="tabular">{distanceValue(shown.meters, units)}</span> {unit}{:else}<span class="tabular">{distanceValue(total, units)}</span> {unit} in all{/if}
  </p>
  <ol class="bars-plot" aria-hidden="true" onpointerleave={() => (active = null)}>
    {#each bars as b, i (b.key)}
      <li class="bars-col" class:is-active={active === i} style:--i={i} onpointerenter={() => (active = i)}>
        <span class="bars-track"><span class="bars-fill" class:is-empty={b.meters <= 0} style:height="{b.meters > 0 ? Math.max(3, (b.meters / top) * 100) : 0}%"></span></span>
        <span class="bars-key">{b.short}</span>
      </li>
    {/each}
  </ol>
  <table class="visually-hidden">
    <caption>{label}</caption>
    <tbody>
      {#each bars as b (b.key)}
        <tr><th scope="row">{b.long}</th><td>{distanceValue(b.meters, units)} {unit}</td></tr>
      {/each}
    </tbody>
  </table>
</figure>
