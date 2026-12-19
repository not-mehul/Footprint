<script lang="ts">
  // The next three days at a route's start, and on its top when that's
  // well above the start, from Open-Meteo. Off until asked for, since it
  // sends the two places (rounded to about a kilometre).
  import { temperature, weatherWarning, weatherWords, windSpeed, type PlaceForecast } from '../domain/weather';
  import { formatClock } from '../domain/units';
  import { OfflineError } from '../online/net';
  import { forecast } from '../online/weather';
  import { app } from '../state/app.svelte';
  import Icon from './ui/Icon.svelte';

  interface Place {
    lat: number;
    lon: number;
    elevation: number | null;
  }
  let { start, top = null }: { start: Place; top?: Place | null } = $props();

  const allowed = $derived(app.settings.weather);
  const imperial = $derived(app.settings.units === 'imperial');
  /** The top is worth its own row only if it's well above the start. */
  const withTop = $derived(!!top && top.elevation !== null && start.elevation !== null && top.elevation - start.elevation >= 200);

  let places = $state.raw<PlaceForecast[]>([]);
  let fetchedAt = $state(0);
  let status = $state<'loading' | 'ready' | 'offline' | 'failed'>('loading');
  $effect(() => {
    if (!allowed) return;
    const ask = withTop ? [start, top!] : [start];
    const abort = new AbortController();
    status = 'loading';
    forecast(ask, abort.signal)
      .then((f) => {
        places = f.places;
        fetchedAt = f.at;
        status = f.places.length ? 'ready' : 'failed';
      })
      .catch((err: unknown) => {
        if (!abort.signal.aborted) status = err instanceof OfflineError ? 'offline' : 'failed';
      });
    return () => abort.abort();
  });

  const dayName = (date: string, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${date}T12:00`).toLocaleDateString(undefined, { weekday: 'long' }));
  const warnings = $derived([...new Set(places.flatMap((p) => p.days.slice(0, 2).map(weatherWarning)).filter((w): w is string => !!w))]);
</script>

<div class="panel weather" id="weather">
  {#if !allowed}
    <p class="t-body-small">See the next three days here, at the start and on the top. The forecast comes from <strong>Open-Meteo</strong>, sent those two places rounded to about a kilometre.</p>
    <button type="button" class="btn btn-secondary" id="allowWeather" onclick={() => void app.set({ weather: true })}><Icon name="cloudSun" size={18} />Show the forecast</button>
  {:else if status === 'loading'}
    <p class="t-hint">Asking for the forecast…</p>
  {:else if status === 'offline'}
    <p class="t-hint">No signal, so no forecast. Check before you leave.</p>
  {:else if status === 'failed'}
    <p class="t-hint">The forecast didn’t come through. Try again later.</p>
  {:else}
    <table class="weather-days">
      <tbody>
        {#each places[0]!.days as d, i (d.date)}
          {@const w = weatherWords(d.code)}
          {@const up = withTop ? places[1]?.days[i] : undefined}
          <tr>
            <th scope="row" class="t-body-small">{dayName(d.date, i)}</th>
            <td><span class="weather-sky"><Icon name={w.icon} size={18} /><span class="t-data-small">{w.words}</span></span></td>
            <td class="t-data">{temperature(d.max, imperial)}<span class="t-data-small weather-low">{temperature(d.min, imperial)}</span></td>
            <td class="t-data-small">{d.rain !== null ? `${d.rain}%` : ''}</td>
            <td class="t-data-small"><span class="weather-wind"><Icon name="wind" size={14} />{windSpeed(d.gusts, imperial)}</span></td>
          </tr>
          {#if up}
            <tr class="weather-top">
              <th scope="row" class="t-data-small">On the top</th>
              <td><span class="weather-sky"><Icon name={weatherWords(up.code).icon} size={16} /><span class="t-data-small">{weatherWords(up.code).words}</span></span></td>
              <td class="t-data-small">{temperature(up.max, imperial)}<span class="weather-low">{temperature(up.min, imperial)}</span></td>
              <td class="t-data-small">{up.rain !== null ? `${up.rain}%` : ''}</td>
              <td class="t-data-small"><span class="weather-wind"><Icon name="wind" size={14} />{windSpeed(up.gusts, imperial)}</span></td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
    {#each warnings as w (w)}<p class="notice weather-warning" role="status"><Icon name="triangleAlert" size={18} /><span class="notice-text"><span class="notice-title">{w}</span></span></p>{/each}
    {#if Date.now() - fetchedAt > 3_600_000}<p class="t-hint" id="weatherAge">Kept from {formatClock(fetchedAt)}, when there was a signal.</p>{/if}
    <p class="t-hint">Highs and lows, chance of rain, and the strongest gusts. Weather data by Open-Meteo.com (CC BY 4.0).</p>
  {/if}
</div>
