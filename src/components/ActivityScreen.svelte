<script lang="ts">
  // An activity's summary: its map, the figures, the climb, the splits and
  // the pins dropped along the way. The More menu (style.md §8.24) holds
  // export, sharing, Health Connect, keeping it as a route, and delete.
  import { countUp } from 'dusk-dawn';
  import { getSession, sessionPoints, sessionWaypoints } from '../db/store';
  import { boundsOf, cumulativeDistances, pointAlong } from '../domain/geo';
  import type { Session, TrackPoint, Waypoint } from '../domain/model';
  import { computeStats } from '../domain/stats';
  import { distanceUnit, distanceValue, elevationUnit, elevationValue, formatClimb, formatClock, formatDay, formatDuration, formatPace, formatSpeed, paceUnit, speedUnit, splitPace, splitUnit } from '../domain/units';
  import { empty, lines, point } from '../map/geojson';
  import { isNative } from '../platform/native';
  import { CATEGORY } from '../lib/categories';
  import { exportActivity, removeActivity, renameActivity, saveActivityAsRoute, sendToHealth, type ExportFormat } from '../state/actions';
  import { app } from '../state/app.svelte';
  import { ui } from '../state/ui.svelte';
  import { putSession } from '../db/store';
  import { changeType, joinActivities } from '../state/record';
  import { sessionPhotos } from '../db/store';
  import { addPhotos, PhotoUrls } from '../state/photos';
  import PhotoStrip from './PhotoStrip.svelte';
  import type { Photo } from '../domain/model';
  import type { ActivityType } from '../domain/model';
  import ElevationChart from './ElevationChart.svelte';
  import TrailFacts from './TrailFacts.svelte';
  import MapView from './map/MapView.svelte';
  import ExportActions from './ui/ExportActions.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';
  import ScreenHeader from './ui/ScreenHeader.svelte';
  import StatGrid from './ui/StatGrid.svelte';
  import StatTile from './ui/StatTile.svelte';

  // `fresh` marks a summary just finished; its celebration comes as a toast (delight.ts).
  let { id }: { id: string; fresh?: boolean } = $props();

  let session = $state.raw<Session | null>(null);
  let points = $state.raw<TrackPoint[]>([]);
  let waypoints = $state.raw<Waypoint[]>([]);
  let photos = $state.raw<Photo[]>([]);
  let photoOpen = $state<string | null>(null);
  let addingPhotos = $state(false);
  const urls = new PhotoUrls();
  $effect(() => () => urls.clear());
  let missing = $state(false);
  let menuOpen = $state(false);
  let editing = $state(false);
  let busy = $state(false);

  $effect(() => {
    void app.revision;
    void ui.waypointDraft;
    void sessionPhotos(id).then((ph) => (photos = ph));
    void Promise.all([getSession(id), sessionPoints(id), sessionWaypoints(id)]).then(([s, p, w]) => {
      if (!s) {
        missing = true;
        return;
      }
      missing = false;
      session = s;
      points = p;
      waypoints = w;
    });
  });
  $effect(() => {
    // Gone (deleted, or joined into another): this screen closes, unless another has already taken its place.
    const top = ui.screen;
    if (missing && top?.kind === 'activity' && top.id === id) ui.close();
  });

  const units = $derived(app.settings.units);
  const computed = $derived(session ? computeStats(points, session.type, splitUnit(units), session.barometric) : null);
  const track = $derived.by(() => {
    const out: [number, number][][] = [];
    let seg = -1;
    for (const p of points) {
      if (p.accuracyMeters > 50) continue;
      if (p.segment !== seg) {
        out.push([]);
        seg = p.segment;
      }
      out[out.length - 1]!.push([p.longitude, p.latitude]);
    }
    return out;
  });
  const flat = $derived(track.flat());
  const flatCum = $derived(cumulativeDistances(flat));
  /** The spot a finger is on along the profile, shown on the map (the profile's distance scaled to the line's). */
  let scrubAt = $state<number | null>(null);
  const cursor = $derived.by(() => {
    if (scrubAt === null || flat.length < 2 || !computed?.profile.length) return empty();
    const profileLength = computed.profile[computed.profile.length - 1]![0] || 1;
    const p = pointAlong(flat, flatCum, (scrubAt / profileLength) * flatCum[flatCum.length - 1]!);
    return p ? point(p.point[0], p.point[1]) : empty();
  });
  const fit = $derived(boundsOf([...track.flat(), ...waypoints.map((w) => [w.longitude, w.latitude] as [number, number])]));
  const urlOf = (p: Photo, which: 'thumb' | 'image') => urls.get(`${p.id}:${which}`, which === 'thumb' ? p.thumb : p.image);
  const photoMarks = $derived(photos.filter((p) => p.latitude !== null && p.longitude !== null).map((p) => ({ id: p.id, lat: p.latitude!, lon: p.longitude!, url: urlOf(p, 'thumb') })));
  async function keepPhotos(files: File[]) {
    addingPhotos = true;
    try {
      await addPhotos(files, { sessionId: id });
    } finally {
      addingPhotos = false;
    }
  }
  const pins = $derived(waypoints.map((w) => ({ id: w.id, lon: w.longitude, lat: w.latitude, category: w.category, name: w.name })));
  const isRun = $derived(session?.type === 'run');
  const avgSpeed = $derived(session && session.movingTimeMs > 0 ? session.totalDistanceMeters / (session.movingTimeMs / 1000) : null);
  const hasHeights = $derived(!!computed && computed.stats.maxAltitude !== null);
  const complete = $derived(computed ? computed.splits.filter((sp) => sp.complete && sp.ms > 0) : []);
  // A fastest split means something only with three or more to compare.
  const showFastest = $derived(complete.length >= 3);
  const topSpeed = $derived(Math.max(1e-9, ...(computed?.splits ?? []).filter((sp) => sp.ms > 0).map((sp) => sp.meters / sp.ms)));
  /** A split's bar: its speed against the fastest, never so short it vanishes. */
  const barOf = (sp: { meters: number; ms: number }) => (sp.ms > 0 ? Math.max(8, Math.round(((sp.meters / sp.ms) / topSpeed) * 100)) : 0);
  const fastest = $derived(computed ? Math.min(...computed.splits.filter((s) => s.complete).map((s) => s.ms / s.meters)) : Infinity);

  function openPin(pinId: string) {
    const w = waypoints.find((x) => x.id === pinId);
    if (w) ui.waypointDraft = { id: w.id, sessionId: w.sessionId, routeId: null, latitude: w.latitude, longitude: w.longitude, elevationMeters: w.elevationMeters };
  }

  async function run(fn: () => Promise<unknown>) {
    menuOpen = false;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  const exportAs = (format: ExportFormat, how: 'share' | 'save') => run(() => exportActivity(id, format, how));

  async function remove() {
    menuOpen = false;
    ui.close();
    await removeActivity(id);
  }

  let name = $state('');
  let note = $state('');
  let kind = $state<ActivityType>('run');
  function startEdit() {
    menuOpen = false;
    name = session?.name ?? '';
    note = session?.note ?? '';
    kind = session?.type ?? 'run';
    editing = true;
  }
  async function saveEdit() {
    if (!session) return;
    await renameActivity(id, name);
    const s = await getSession(id);
    if (s) await putSession({ ...s, note: note.trim() });
    if (kind !== session.type) await changeType(id, kind);
    await app.refresh();
    editing = false;
  }

  // Joining: the activities within a day either side, nearest first.
  let joining = $state(false);
  const neighbours = $derived(session ? app.sessions.filter((s) => s.id !== id && Math.abs(s.startTime - session!.startTime) < 86_400_000).sort((a, b) => Math.abs(a.startTime - session!.startTime) - Math.abs(b.startTime - session!.startTime)) : []);
  async function join(other: string) {
    joining = false;
    const o = app.sessions.find((s) => s.id === other);
    if (!session || !o) return;
    // The earlier one is kept: its page takes this one's place first, so this one can go.
    if (o.startTime < session.startTime) ui.open({ kind: 'activity', id: other }, true);
    await joinActivities(id, other);
  }
  function cut(mode: 'trim' | 'split') {
    menuOpen = false;
    ui.open({ kind: 'cut', id, mode });
  }
</script>

<ScreenHeader title={session?.name ?? ''} onback={() => ui.close()}>
  {#snippet actions()}
    <button type="button" class="btn-icon" id="activityMore" aria-label="More" title="More" onclick={() => (menuOpen = true)}><Icon name="menu" size={20} /></button>
  {/snippet}
</ScreenHeader>

{#if session && computed}
  <main class="summary">
    <div class="summary-side">
      <div class="summary-map">
        <MapView label="Map of {session.name}" overlays={{ track: lines(track), cursor }} {pins} {fit} still onpinclick={openPin} photos={photoMarks} onphotoclick={(pid) => (photoOpen = pid)} />
      </div>
    </div>

    <div class="summary-body stack">
      <p class="eyebrow">{formatDay(session.startTime)} · {formatClock(session.startTime)}{session.endTime ? `–${formatClock(session.endTime)}` : ''}</p>

      <StatGrid columns={3} label="Figures">
        <StatTile size="hero" wide label="Distance" unit={distanceUnit(units)}>
          <span class="t-display-emphasized hero-figure" use:countUp={{ value: Number(distanceValue(session.totalDistanceMeters, units)), decimals: 2 }}>{distanceValue(session.totalDistanceMeters, units)}</span>
        </StatTile>
        <StatTile label="Moving" value={formatDuration(session.movingTimeMs)} />
        <StatTile label={isRun ? 'Pace' : 'Speed'} unit={isRun ? paceUnit(units) : speedUnit(units)} value={isRun ? formatPace(avgSpeed, units) : formatSpeed(avgSpeed, units)} />
        <StatTile label="Elapsed" value={formatDuration(session.elapsedTimeMs)} />
        <StatTile label="Climb" unit={elevationUnit(units)} value={hasHeights ? `+${elevationValue(session.elevationGainMeters, units)}` : '–'} />
        <StatTile label="Descent" unit={elevationUnit(units)} value={hasHeights ? `−${elevationValue(session.elevationLossMeters, units)}` : '–'} />
        <StatTile label="Highest" unit={elevationUnit(units)} value={formatClimb(computed.stats.maxAltitude, units)} />
      </StatGrid>

      {#if session.note}<p class="summary-note t-body-small">{session.note}</p>{/if}

      <h2 class="t-section-label section-label">Elevation</h2>
      <div class="panel chart-panel">
        <ElevationChart profile={computed.profile} {units} label="Elevation profile" onscrub={(d) => (scrubAt = d)} />
        {#if hasHeights}<p class="t-hint">{session.barometric ? 'Heights from the barometer.' : 'Heights from GPS, smoothed.'}</p>{/if}
      </div>

      {#if computed.splits.length > 1}
        <h2 class="t-section-label section-label">Splits</h2>
        <div class="panel splits-panel">
          <table class="splits">
            <thead>
              <tr>
                <th scope="col" class="split-n">{distanceUnit(units)}</th>
                <th scope="col" class="split-bar"><span class="visually-hidden">{isRun ? 'Pace' : 'Speed'}, as a bar</span></th>
                <th scope="col">{isRun ? 'Pace' : 'Time'}</th>
                <th scope="col">Climb</th>
              </tr>
            </thead>
            <tbody>
              {#each computed.splits as sp (sp.index)}
                {@const isFastest = showFastest && sp.complete && sp.ms / sp.meters === fastest}
                <tr class:is-fastest={isFastest}>
                  <th scope="row" class="split-n">
                    {#if isFastest}<span class="fastest-dot" aria-hidden="true"></span>{/if}{sp.complete ? sp.index : distanceValue(sp.meters, units)}{#if isFastest}<span class="visually-hidden"> (fastest)</span>{/if}
                  </th>
                  <td class="split-bar"><span class="split-track"><span class="split-fill" style:width="{barOf(sp)}%"></span></span></td>
                  <td class="tabular">{isRun ? splitPace(sp.meters, sp.ms, units) : formatDuration(sp.ms)}</td>
                  <td class="tabular">{hasHeights ? (sp.gain >= 1 ? `+${elevationValue(sp.gain, units)}` : '0') : '–'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if showFastest}<p class="t-hint splits-legend"><span class="fastest-dot" aria-hidden="true"></span>Fastest {distanceUnit(units)}</p>{/if}
        </div>
      {/if}

      {#if flat.length > 1}
        <h2 class="t-section-label section-label">The ground</h2>
        <TrailFacts coords={flat} profile={computed.profile} distanceM={session.totalDistanceMeters} climbM={session.elevationGainMeters} {units} />
      {/if}

      <h2 class="t-section-label section-label">Photos</h2>
      <PhotoStrip {photos} {urlOf} onadd={(f) => void keepPhotos(f)} open={photoOpen} onopen={(pid) => (photoOpen = pid)} busy={addingPhotos} />

      {#if waypoints.length}
        <h2 class="t-section-label section-label">Pins</h2>
        <ul class="panel menu-list pin-list">
          {#each waypoints as w (w.id)}
            <li>
              <button type="button" class="menu-row" onclick={() => openPin(w.id)}>
                <Icon name={CATEGORY[w.category].icon} size={20} />
                <span class="menu-row-text">{w.name}{#if w.note}<span class="t-hint pin-note">{w.note}</span>{/if}</span>
                <Icon name="chevronRight" size={18} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      {#if session.syncedToHealthConnect}<p class="t-hint summary-foot"><Icon name="heartPulse" size={14} /> Sent to Health Connect.</p>{/if}
    </div>
  </main>
{/if}

{#if menuOpen && session}
  <Modal title={session.name} closeLabel="Close" onclose={() => (menuOpen = false)}>
    <ExportActions busy={busy} onexport={(f, how) => void exportAs(f, how)} onhealth={isNative() ? () => void run(() => sendToHealth(id)) : null} />
    <ul class="menu-list">
      <li>
        <button type="button" class="menu-row" onclick={() => void run(() => saveActivityAsRoute(id))}>
          <Icon name="route" size={20} /><span class="menu-row-text">Keep as a route</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="editActivity" onclick={startEdit}>
          <Icon name="pencil" size={20} /><span class="menu-row-text">Name, note, run or hike</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="trimActivity" onclick={() => cut('trim')}>
          <Icon name="ruler" size={20} /><span class="menu-row-text">Trim the start and end</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      <li>
        <button type="button" class="menu-row" id="splitActivity" onclick={() => cut('split')}>
          <Icon name="squareDashed" size={20} /><span class="menu-row-text">Split in two</span><Icon name="chevronRight" size={18} />
        </button>
      </li>
      {#if neighbours.length}
        <li>
          <button type="button" class="menu-row" id="joinActivity" onclick={() => { menuOpen = false; joining = true; }}>
            <Icon name="plus" size={20} /><span class="menu-row-text">Join with another</span><Icon name="chevronRight" size={18} />
          </button>
        </li>
      {/if}
      <li>
        <button type="button" class="menu-row is-danger" id="deleteActivity" onclick={remove}>
          <Icon name="trash" size={20} /><span class="menu-row-text">Delete</span>
        </button>
      </li>
    </ul>
  </Modal>
{/if}

{#if editing}
  <Modal title="Name, note, run or hike" closeLabel="Close" onclose={() => (editing = false)}>
    <div class="segmented full" role="radiogroup" aria-label="Activity">
      <button type="button" role="radio" id="typeRun" aria-checked={kind === 'run'} onclick={() => (kind = 'run')}>Run</button>
      <button type="button" role="radio" id="typeHike" aria-checked={kind === 'hike'} onclick={() => (kind = 'hike')}>Hike</button>
    </div>
    <label class="field">
      <span class="t-field-label">Name</span>
      <input class="input" id="activityName" type="text" maxlength="120" bind:value={name} />
    </label>
    <label class="field">
      <span class="t-field-label">Note</span>
      <textarea class="textarea" rows="3" maxlength="4000" placeholder="Legs heavy after the switchbacks." bind:value={note}></textarea>
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-muted" onclick={() => (editing = false)}>Cancel</button>
      <button type="button" class="btn btn-primary" id="saveActivityEdit" disabled={!name.trim()} onclick={saveEdit}>Save</button>
    </div>
  </Modal>
{/if}

{#if joining && session}
  <Modal title="Join with another" closeLabel="Close" onclose={() => (joining = false)}>
    <p class="t-body-small">One activity from two, in time order. The earlier keeps its name; the pins and photos of both stay.</p>
    <ul class="menu-list" id="joinChoices">
      {#each neighbours as s (s.id)}
        <li>
          <button type="button" class="menu-row" data-id={s.id} onclick={() => void join(s.id)}>
            <Icon name={s.type === 'run' ? 'activity' : 'mountain'} size={20} />
            <span class="menu-row-text">{s.name}<span class="t-hint pin-note">{formatDay(s.startTime)} · {formatClock(s.startTime)} · {distanceValue(s.totalDistanceMeters, units)} {distanceUnit(units)}</span></span>
          </button>
        </li>
      {/each}
    </ul>
  </Modal>
{/if}
