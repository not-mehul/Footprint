// ============================================================
// The activity being recorded: its points as they arrive, its live
// numbers, the route it follows and where along it the walker is.
//
// Points are written to the database every few seconds, and the live
// numbers are worked from them with the same arithmetic the summary
// uses (domain/stats.ts). If the app is closed mid-run, the service
// keeps recording; opening the app again rebuilds everything from the
// stored points and drains whatever the service kept meanwhile.
// ============================================================

import { addPoints, deleteSession, getRoute, getSession, openSession, putSession, putWaypoint, sessionPoints } from '../db/store';
import { defaultSessionName, newId, type ActivityType, type PlannedRoute, type Session, type TrackPoint, type Waypoint } from '../domain/model';
import { RouteGuide, type GuideCues, type GuideEvent, type GuideState, type Turn } from '../domain/navigation';
import { StatsAccumulator, type LiveStats, type Split } from '../domain/stats';
import { distanceUnit, splitUnit } from '../domain/units';
import { guideCues } from '../map/trails';
import type { RouteForService, ServiceCue } from '../platform/native';
import { continueWebRecording, ensureLocation, pointSource } from '../platform/tracker';
import { app } from './app.svelte';

const FLUSH_MS = 4000;

export type RecorderPhase = 'idle' | 'starting' | 'recording' | 'paused';

class Recorder {
  phase = $state<RecorderPhase>('idle');
  session = $state.raw<Session | null>(null);
  stats = $state.raw<LiveStats | null>(null);
  /** The track so far, one line per stretch between pauses, [lon, lat]. */
  track = $state.raw<[number, number][][]>([]);
  /** [distance, altitude] for the elevation chart. */
  profile = $state.raw<[number, number][]>([]);
  last = $state.raw<TrackPoint | null>(null);
  route = $state.raw<PlannedRoute | null>(null);
  guide = $state.raw<GuideState | null>(null);
  /** The newest thing worth saying about the route ("Turn left in 30 m"). */
  alert = $state.raw<GuideEvent | null>(null);
  /** Ticks every second while recording, for the clock. */
  now = $state(Date.now());
  /** Whether the points come from the Android service (alerts are raised there too). */
  native = $state(false);

  private acc: StatsAccumulator | null = null;
  private routeGuide: RouteGuide | null = null;
  private cues: GuideCues | null = null;
  private cueJob: AbortController | null = null;
  private pending: TrackPoint[] = [];
  private flushing: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastStored = 0;
  private banked = 0;
  private activeSince = 0;
  private segment = 0;
  private unsubscribe: (() => void)[] = [];
  private listeners = new Set<(e: GuideEvent) => void>();
  private splitListeners = new Set<(split: Split, totalMs: number) => void>();
  private splitsSaid = 0;
  /** Called when the service was stopped outside the page (its notification's Stop). */
  stoppedElsewhere: (() => void) | null = null;

  /** Wall-clock time recorded, pauses left out. */
  get elapsedMs(): number {
    return this.banked + (this.phase === 'recording' ? Math.max(0, this.now - this.activeSince) : 0);
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  onGuideEvent(fn: (e: GuideEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Each km (or mile) as it's completed, with the time recorded so far. */
  onSplit(fn: (split: Split, totalMs: number) => void): () => void {
    this.splitListeners.add(fn);
    return () => this.splitListeners.delete(fn);
  }

  /** Starts recording. Resolves false if location was refused. */
  async start(type: ActivityType, routeId: string | null = null): Promise<boolean> {
    if (this.active) return true;
    this.phase = 'starting';
    const allowed = await ensureLocation().catch(() => 'denied' as const);
    if (allowed !== 'granted') {
      this.phase = 'idle';
      return false;
    }
    const now = Date.now();
    const session: Session = {
      id: newId(),
      name: defaultSessionName(type, new Date(now)),
      type,
      status: 'recording',
      startTime: now,
      endTime: null,
      totalDistanceMeters: 0,
      movingTimeMs: 0,
      elapsedTimeMs: 0,
      elevationGainMeters: 0,
      elevationLossMeters: 0,
      routeId,
      syncedToHealthConnect: false,
      barometric: false,
      note: '',
      updatedAt: now,
    };
    await putSession(session);
    await app.set({ lastActivityType: type });
    this.reset(session);
    this.route = routeId ? ((await getRoute(routeId)) ?? null) : null;
    this.setGuide();
    this.banked = 0;
    this.activeSince = now;
    this.segment = 0;
    const source = pointSource();
    this.native = source.native;
    this.listen();
    try {
      await source.start({
        sessionId: session.id,
        type,
        title: session.name,
        batterySaver: app.settings.batterySaver,
        unit: distanceUnit(app.settings.units),
        route: this.routeForService(),
        splits: app.settings.splitAnnouncements,
      });
      const status = await source.status();
      if (status?.barometer) this.markBarometric();
    } catch (err) {
      console.error('Could not start tracking', err);
      this.stopListening();
      await deleteSession(session.id);
      this.phase = 'idle';
      this.session = null;
      throw err;
    }
    this.phase = 'recording';
    this.tick();
    return true;
  }

  async pause(): Promise<void> {
    if (this.phase !== 'recording') return;
    await pointSource().pause();
    this.pausedHere();
  }

  private pausedHere() {
    this.banked += Math.max(0, Date.now() - this.activeSince);
    this.phase = 'paused';
    if (this.session) void this.saveSession({ status: 'paused' });
    void this.flush();
  }

  async resume(): Promise<void> {
    if (this.phase !== 'paused') return;
    await pointSource().resume();
    this.resumedHere();
  }

  private resumedHere() {
    this.segment += 1;
    this.activeSince = Date.now();
    this.phase = 'recording';
    if (this.session) void this.saveSession({ status: 'recording' });
  }

  /** Finishes the activity and returns it, or null if it was too short to keep. */
  async stop(): Promise<Session | null> {
    if (!this.session) return null;
    const source = pointSource();
    if (this.phase === 'recording') this.banked += Math.max(0, Date.now() - this.activeSince);
    await source.stop().catch(() => undefined);
    // Whatever the service still held.
    await this.catchUp();
    await this.flush();
    this.acc!.finish();
    const s = this.acc!.snapshot();
    const session: Session = {
      ...this.session,
      status: 'done',
      endTime: this.last?.timestamp ?? Date.now(),
      totalDistanceMeters: s.distance,
      movingTimeMs: s.movingMs,
      elapsedTimeMs: Math.max(this.banked, s.elapsedMs),
      elevationGainMeters: s.gain,
      elevationLossMeters: s.loss,
    };
    const points = this.lastStored > 0;
    this.stopListening();
    this.phase = 'idle';
    this.session = null;
    if (!points) {
      // Nothing was recorded: nothing to keep.
      await deleteSession(session.id);
      return null;
    }
    await putSession(session);
    await app.refresh();
    return session;
  }

  /** Drops the activity being recorded altogether. */
  async discard(): Promise<void> {
    if (!this.session) return;
    const id = this.session.id;
    await pointSource().stop().catch(() => undefined);
    this.stopListening();
    this.phase = 'idle';
    this.session = null;
    this.pending = [];
    await deleteSession(id);
  }

  /** On opening the app: carries on with an activity that was under way. */
  async restore(): Promise<boolean> {
    const session = await openSession();
    if (!session) return false;
    const source = pointSource();
    const status = await source.status();
    // The web build can't keep recording without the page: treat it as paused.
    const running = source.native ? !!status?.active && status.sessionId === session.id : false;
    this.reset(session);
    this.native = source.native;
    this.route = session.routeId ? ((await getRoute(session.routeId)) ?? null) : null;
    this.setGuide();
    const stored = await sessionPoints(session.id);
    for (const p of stored) this.ingestOne(p, false);
    this.lastStored = stored.at(-1)?.timestamp ?? 0;
    this.segment = stored.at(-1)?.segment ?? 0;
    this.banked = this.acc!.snapshot().elapsedMs;
    this.publish();
    this.listen();
    await this.catchUp();
    if (running) {
      this.phase = status!.paused ? 'paused' : 'recording';
      this.segment = status!.segment;
      if (status!.barometer) this.markBarometric();
    } else {
      this.phase = 'paused';
      if (!source.native) continueWebRecording(session.id, this.segment, true);
    }
    this.activeSince = this.last?.timestamp ?? Date.now();
    this.tick();
    return true;
  }

  /** On waking: what the service recorded while the page slept. */
  async catchUp(): Promise<void> {
    const source = pointSource();
    if (!this.session || !source.native) return;
    const after = Math.max(this.lastStored, this.last?.timestamp ?? 0, ...this.pending.map((p) => p.timestamp));
    const missed = await source.catchUp(this.session.id, after).catch(() => []);
    this.ingest(missed);
  }

  /** Changes the route followed, or stops following one. */
  async follow(routeId: string | null): Promise<void> {
    this.route = routeId ? ((await getRoute(routeId)) ?? null) : null;
    this.setGuide();
    if (this.session) {
      await this.saveSession({ routeId });
      await pointSource().update({ route: this.routeForService() });
    }
  }

  /** Settings that change while recording reach the service at once. */
  async settingsChanged(): Promise<void> {
    if (!this.active) return;
    if (this.routeGuide) this.routeGuide.threshold = app.settings.offRouteThresholdM;
    await pointSource()
      .update({ batterySaver: app.settings.batterySaver, route: this.routeForService(), unit: distanceUnit(app.settings.units), splits: app.settings.splitAnnouncements })
      .catch(() => undefined);
  }

  /** Drops a pin where the walker is. */
  async dropWaypoint(w: Omit<Waypoint, 'id' | 'sessionId' | 'routeId' | 'createdAt' | 'updatedAt'>): Promise<Waypoint | null> {
    if (!this.session) return null;
    const now = Date.now();
    const waypoint: Waypoint = { ...w, id: newId(), sessionId: this.session.id, routeId: null, createdAt: now, updatedAt: now };
    await putWaypoint(waypoint);
    return waypoint;
  }

  // ---------- internals ----------

  private reset(session: Session) {
    this.session = session;
    this.acc = new StatsAccumulator(session.type, splitUnit(app.settings.units), session.barometric);
    this.track = [];
    this.profile = [];
    this.last = null;
    this.pending = [];
    this.lastStored = 0;
    this.alert = null;
    this.splitsSaid = 0;
    this.stats = this.acc.snapshot();
  }

  private markBarometric() {
    if (!this.session || this.session.barometric) return;
    // Climb counted from here on uses the barometer's finer threshold.
    void this.saveSession({ barometric: true });
  }

  private setGuide() {
    const route = this.route;
    const coords = route?.coordinates ?? [];
    this.cueJob?.abort();
    this.cues = null;
    this.routeGuide = coords.length >= 2 ? new RouteGuide(coords, app.settings.offRouteThresholdM) : null;
    this.guide = this.routeGuide?.state ?? null;
    if (!this.routeGuide || !route) return;
    // The junctions take a moment to find (the trail network is read from
    // the map's tiles); the line's own bends serve until then.
    const job = new AbortController();
    this.cueJob = job;
    void guideCues(coords, job.signal)
      .then(({ cues }) => {
        if (job.signal.aborted || this.route?.id !== route.id || !this.routeGuide) return;
        this.cues = cues;
        this.routeGuide.setCues(cues);
        if (this.active) void pointSource().update({ route: this.routeForService() }).catch(() => undefined);
      })
      .catch(() => undefined);
  }

  private routeForService(): RouteForService | null {
    const r = this.route;
    if (!r || r.coordinates.length < 2) return null;
    const pack = (turns: Turn[]) => turns.map((t) => [Math.round(t.along * 10) / 10, Math.round(t.angle), t.direction, t.announce] as ServiceCue);
    return {
      coordinates: r.coordinates.map((c) => [c[0], c[1]]),
      thresholdM: app.settings.offRouteThresholdM,
      offRoute: app.settings.offRouteAlerts,
      turns: app.settings.turnAlerts,
      sound: app.settings.alertSound,
      voice: app.settings.alertVoice,
      name: r.name,
      cues: this.cues ? { forward: pack(this.cues.forward), reverse: pack(this.cues.reverse) } : null,
    };
  }

  private listen() {
    const source = pointSource();
    this.stopListening();
    this.unsubscribe.push(
      source.onPoints((points) => this.ingest(points)),
      source.onState((s) => {
        if (!this.session || s.sessionId !== this.session.id) return;
        if (!s.active) {
          // Stopped from the notification: finish here too.
          this.stoppedElsewhere?.();
        } else if (s.paused && this.phase === 'recording') this.pausedHere();
        else if (!s.paused && this.phase === 'paused') this.resumedHere();
      }),
    );
    this.timer = setInterval(() => this.tick(), 1000);
  }

  private stopListening() {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    clearInterval(this.timer);
  }

  private tick() {
    this.now = Date.now();
    if (this.acc) this.stats = this.acc.snapshot(this.now);
    if (this.pending.length && this.now - (this.pending[0]?.timestamp ?? this.now) > FLUSH_MS) void this.flush();
  }

  private ingest(points: readonly TrackPoint[]) {
    if (!this.session || !points.length) return;
    for (const p of points) this.ingestOne(p, true);
    this.publish();
  }

  private ingestOne(p: TrackPoint, keep: boolean) {
    if (!this.acc || !this.session || p.sessionId !== this.session.id) return;
    if (this.last && p.timestamp <= this.last.timestamp) return;
    this.acc.add(p);
    if (this.acc.splits.length > this.splitsSaid) {
      if (keep) for (const split of this.acc.splits.slice(this.splitsSaid)) for (const fn of this.splitListeners) fn(split, this.acc.movingMs);
      this.splitsSaid = this.acc.splits.length;
    }
    const lines = this.track;
    const lastLine = lines[lines.length - 1];
    if (!lastLine || p.segment !== this.last?.segment) lines.push([[p.longitude, p.latitude]]);
    else lastLine.push([p.longitude, p.latitude]);
    this.last = p;
    if (keep) this.pending.push(p);
    if (this.routeGuide && keep) {
      for (const e of this.routeGuide.update(p)) {
        const wanted = (e.type === 'off-route' || e.type === 'back-on-route') ? app.settings.offRouteAlerts : e.type === 'turn' ? app.settings.turnAlerts : true;
        if (!wanted) continue;
        this.alert = e;
        for (const fn of this.listeners) fn(e);
      }
    } else if (this.routeGuide) {
      this.routeGuide.update(p);
    }
  }

  private publish() {
    // New arrays so the map and HUD see the change.
    this.track = this.track.map((l) => l);
    this.profile = this.acc ? [...this.acc.profile] : [];
    this.stats = this.acc?.snapshot(Date.now()) ?? null;
    this.guide = this.routeGuide ? { ...this.routeGuide.state } : null;
  }

  /** Writes the waiting points, and the session's running totals. */
  flush(): Promise<void> {
    this.flushing ??= (async () => {
      try {
        while (this.pending.length) {
          const batch = this.pending.splice(0, this.pending.length);
          await addPoints(batch);
          const upTo = batch[batch.length - 1]!.timestamp;
          this.lastStored = Math.max(this.lastStored, upTo);
          if (this.session) await pointSource().stored(this.session.id, upTo).catch(() => undefined);
        }
        if (this.session && this.acc) {
          const s = this.acc.snapshot();
          await this.saveSession({ totalDistanceMeters: s.distance, movingTimeMs: s.movingMs, elevationGainMeters: s.gain, elevationLossMeters: s.loss, elapsedTimeMs: this.elapsedMs });
        }
      } finally {
        this.flushing = null;
      }
    })();
    return this.flushing;
  }

  private async saveSession(patch: Partial<Session>) {
    if (!this.session) return;
    const id = this.session.id;
    this.session = { ...this.session, ...patch };
    const stored = await getSession(id);
    if (stored && stored.status !== 'done') await putSession({ ...stored, ...patch });
  }
}

export const recorder = new Recorder();
