<script lang="ts">
  // One topo map. MapLibre is loaded the first time a map is shown, the
  // style is built from the theme's tokens and rebuilt on `themechange`
  // (style.md §10), and the overlays (a route, a track, a plan, a pin) are
  // GeoJSON the screen hands in. Every tile goes through the `fp://`
  // protocol, so what has been seen once can be seen again offline.
  import 'maplibre-gl/dist/maplibre-gl.css';
  import type { GeoJSONSource, Map as MlMap, Marker } from 'maplibre-gl';
  import { mount, unmount, type Snippet } from 'svelte';
  import type { Bounds } from '../../domain/geo';
  import type { WaypointCategory } from '../../domain/model';
  import type { FC } from '../../map/geojson';
  import { contourUrl, loadMapLibre } from '../../map/maplibre';
  import { ARROW, buildStyle, CONE, OVERLAYS, type Overlay } from '../../map/style';
  import { addPoiImage, POI_IMAGE, repaintPoiImages } from '../../map/pois';
  import { empty, endsOf, partialLines } from '../../map/geojson';
  import { moving } from '../../state/motion.svelte';
  import { CATEGORY } from '../../lib/categories';
  import { online } from '../../map/tilecache';
  import { token } from '../../platform/theme';
  import { app } from '../../state/app.svelte';
  import { ui } from '../../state/ui.svelte';
  import Icon from '../ui/Icon.svelte';

  export interface MapPin {
    id: string;
    lon: number;
    lat: number;
    category: WaypointCategory;
    name: string;
  }

  export interface MapHit {
    layer: string;
    properties: Record<string, unknown>;
    /** Where the feature is (a point's own place), else where the tap was. */
    at: [number, number];
  }

  export interface MapMove {
    center: [number, number];
    zoom: number;
    bounds: Bounds;
  }

  interface Props {
    /** What the map is of, for screen readers ("Map of Morning run"). */
    label: string;
    overlays?: Partial<Record<Overlay, FC>>;
    pins?: readonly MapPin[];
    /** Fits the view to these bounds whenever they change. */
    fit?: Bounds | null;
    /** Keeps the view centred here while set (follow mode). */
    follow?: [number, number] | null;
    /** While following: turns the map so this bearing is up (the way the walker faces). */
    bearing?: number | null;
    /** Where to open when there is nothing to fit. */
    center?: [number, number] | null;
    zoom?: number;
    /** A still picture: no panning or zooming (the summary's map). */
    still?: boolean;
    onmapclick?: (at: [number, number]) => void;
    /** Layers a tap can land on; a tap on one calls onfeatureclick in place of onmapclick. */
    clickLayers?: readonly string[];
    onfeatureclick?: (hit: MapHit) => void;
    onpinclick?: (id: string) => void;
    /** Photos placed on the map, each a small round thumbnail. */
    photos?: readonly { id: string; lon: number; lat: number; url: string }[];
    onphotoclick?: (id: string) => void;
    onmove?: (view: MapMove) => void;
    /** The person moved the map themselves (to stop following). */
    onuserpan?: () => void;
    onready?: (map: MlMap) => void;
    /**
     * Marks where the route or track starts and finishes: both (a finished line),
     * the start only (one still being drawn), or neither.
     */
    ends?: 'both' | 'start' | 'none';
    /** Says "No map saved here" where no map tiles drew (on by default for maps you can move). */
    emptyNotice?: boolean;
    /** Draw the track (or route) in from its start when it first appears: a summary opening. */
    drawIn?: boolean;
    children?: Snippet;
  }

  let { label, overlays = {}, pins = [], photos = [], onphotoclick, fit = null, follow = null, bearing = null, center = null, zoom = 12, still = false, onmapclick, clickLayers = [], onfeatureclick, onpinclick, onmove, onuserpan, onready, emptyNotice, ends = 'both', drawIn = false, children }: Props = $props();

  let container: HTMLDivElement;
  let map = $state.raw<MlMap | null>(null);
  let failed = $state(false);
  /** Null until the view has settled; then whether any map tiles drew here, and whether there's a signal. */
  let blank = $state.raw<{ online: boolean } | null>(null);
  const showBlank = $derived(!!blank && (emptyNotice ?? !still));

  /**
   * Once everything in view has loaded: did any of the map's own layers draw
   * a feature? Offline with nothing kept, none do, and the map would be a
   * plain colour with no word of why. Zoomed out past countries there's
   * little to draw anyway, so it doesn't say.
   */
  function checkBlank(m: MlMap) {
    if (m.getZoom() < 6 || styleOptions.rasterPacks.length) {
      blank = null;
      return;
    }
    const ids = (m.getStyle().layers ?? []).filter((l) => 'source' in l && l.source === 'omt').map((l) => l.id);
    blank = ids.length && m.queryRenderedFeatures({ layers: ids }).length === 0 ? { online: online() } : null;
  }

  const saver = $derived(app.settings.batterySaver);
  const styleOptions = $derived({
    contours: app.settings.contours,
    // Battery Saver keeps the map flat and plain: no shading, no 3D.
    hillshade: app.settings.hillshade && !saver,
    terrain3d: app.settings.terrain3d && !saver && !still,
    imperial: app.settings.units === 'imperial',
    satellite: app.settings.baseMap === 'satellite',
    pois: app.settings.mapPois,
    rasterPacks: app.packs.filter((p) => p.enabled && p.kind === 'raster'),
    contourUrl,
  });

  /**
   * MapLibre opens its credits as a banner the moment the sources name themselves, which can
   * be after load. On a phone-sized map that banner lands over the start button mid-tap, so
   * the first opening is folded back to an (i); a later tap on the (i) still opens it.
   */
  function foldCredits(el: HTMLElement) {
    const attrib = el.querySelector('.maplibregl-ctrl-attrib');
    if (!attrib) return;
    const fold = () => {
      if (!attrib.classList.contains('maplibregl-compact-show')) return false;
      attrib.classList.remove('maplibregl-compact-show');
      attrib.removeAttribute('open');
      return true;
    };
    if (fold()) return;
    const watch = new MutationObserver(() => {
      if (fold()) watch.disconnect();
    });
    watch.observe(attrib, { attributes: true, attributeFilter: ['class'] });
    // The (i) belongs to the person from their first tap on.
    attrib.addEventListener('click', () => watch.disconnect(), { once: true, capture: true });
  }

  function restyle(m: MlMap) {
    m.setStyle(buildStyle(styleOptions), { diff: true });
    repaintPoiImages(m);
    applyOverlays(m);
  }

  /** The chevron drawn along lines: an SDF image, so the style can colour it. */
  function addArrow(m: MlMap) {
    if (m.hasImage(ARROW)) return;
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    // Only the shape counts in an SDF image; the style colours it.
    g.strokeStyle = token('--text-heading');
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(10, 6);
    g.lineTo(21, 16);
    g.lineTo(10, 26);
    g.stroke();
    m.addImage(ARROW, g.getImageData(0, 0, size, size), { sdf: true, pixelRatio: 2 });
  }

  /** The heading cone: a soft wedge pointing up from the dot, an SDF image the style colours. */
  function addCone(m: MlMap) {
    if (m.hasImage(CONE)) return;
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    g.fillStyle = token('--text-heading');
    g.beginPath();
    g.moveTo(size / 2, size / 2);
    g.arc(size / 2, size / 2, size / 2 - 2, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    g.closePath();
    g.fill();
    m.addImage(CONE, g.getImageData(0, 0, size, size), { sdf: true, pixelRatio: 2 });
  }

  /** Marks a new marker to arrive with a little motion; the class goes once it has. */
  function drop(el: HTMLElement, cls: string, i: number) {
    if (!moving()) return;
    el.classList.add(cls);
    el.style.setProperty('--drop-i', String(Math.min(i, 12)));
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
  }

  // The line drawing itself in, once: the frame being drawn, and which overlay it's drawing.
  let drawFrame = 0;
  let drawing: 'track' | 'route' | null = null;
  let drawnOnce = false;

  function drawLine(m: MlMap, id: 'track' | 'route') {
    drawing = id;
    const start = performance.now();
    const ms = 1200;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      // Quick off the mark, easing into the finish.
      const part = partialLines(overlays[id] ?? empty(), 1 - (1 - k) ** 3);
      (m.getSource(id) as GeoJSONSource | undefined)?.setData(part);
      // The finish rides the tip of the line until it gets there.
      if (!overlays.ends) (m.getSource('ends') as GeoJSONSource | undefined)?.setData(endsOf(part, ends));
      if (k < 1) drawFrame = requestAnimationFrame(step);
      else {
        drawFrame = 0;
        drawing = null;
        applyOverlays(m);
      }
    };
    drawFrame = requestAnimationFrame(step);
  }

  function applyOverlays(m: MlMap) {
    if (drawIn && !drawnOnce && moving()) {
      const id = overlays.track?.features.length ? 'track' : overlays.route?.features.length ? 'route' : null;
      if (id) {
        drawnOnce = true;
        drawLine(m, id);
      }
    }
    for (const id of OVERLAYS) {
      if (drawing && (id === drawing || id === 'ends')) continue;
      const data = id === 'ends' && !overlays.ends ? endsOf(overlays.track ?? overlays.route, ends) : overlays[id];
      const source = m.getSource(id) as GeoJSONSource | undefined;
      if (source) source.setData(data ?? { type: 'FeatureCollection', features: [] });
    }
  }

  // The map itself, made once.
  $effect(() => {
    let m: MlMap | null = null;
    let gone = false;
    // Plain on purpose: markers are MapLibre's, not state to react to.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const markers = new Map<string, { marker: Marker; icon: ReturnType<typeof mount>; key: string }>();
    pinMarkers = markers;
    void loadMapLibre()
      .then((lib) => {
        if (gone) return;
        m = new lib.Map({
          container,
          style: buildStyle(styleOptions),
          center: center ?? app.settings.lastView?.center ?? [0, 20],
          zoom: center ? zoom : (app.settings.lastView?.zoom ?? 2),
          interactive: !still,
          // The credits at the bottom left, clear of the start button.
          attributionControl: false,
          // Battery Saver draws at 1×: a quarter of the pixels on a 2× screen.
          pixelRatio: saver ? 1 : undefined,
          fadeDuration: saver ? 0 : 300,
          maxPitch: 70,
          dragRotate: !still,
          cooperativeGestures: false,
        });
        m.addControl(new lib.AttributionControl({ compact: true }), 'bottom-left');
        // Missing tiles offline are expected: the map shows what it has.
        m.on('error', () => undefined);
        m.on('styleimagemissing', (e) => {
          if (e.id === ARROW) addArrow(m!);
          if (e.id === CONE) addCone(m!);
          if (e.id.startsWith(POI_IMAGE)) addPoiImage(m!, e.id);
        });
        foldCredits(container);
        m.on('load', () => {
          addArrow(m!);
          addCone(m!);
          applyOverlays(m!);
          map = m;
          onready?.(m!);
        });
        m.on('idle', () => checkBlank(m!));
        m.on('moveend', () => {
          const c = m!.getCenter();
          const b = m!.getBounds();
          onmove?.({ center: [c.lng, c.lat], zoom: m!.getZoom(), bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] });
        });
        m.on('dragstart', (e) => {
          if (e.originalEvent) onuserpan?.();
        });
        m.on('click', (e) => {
          const at: [number, number] = [e.lngLat.lng, e.lngLat.lat];
          const layers = clickLayers.filter((id) => m!.getLayer(id));
          if (layers.length && onfeatureclick) {
            const r = 12;
            const hits = m!.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers });
            // The layer listed first wins where two overlap.
            hits.sort((a, b) => layers.indexOf(a.layer.id) - layers.indexOf(b.layer.id));
            const hit = hits[0];
            if (hit) {
              const g = hit.geometry;
              onfeatureclick({ layer: hit.layer.id, properties: { ...hit.properties }, at: g.type === 'Point' ? [g.coordinates[0]!, g.coordinates[1]!] : at });
              return;
            }
          }
          onmapclick?.(at);
        });
      })
      .catch((err: unknown) => {
        console.error('Map failed to load', err);
        failed = true;
      });
    const resize = new ResizeObserver(() => m?.resize());
    resize.observe(container);
    const repaint = () => {
      if (m?.isStyleLoaded()) restyle(m);
    };
    addEventListener('themechange', repaint);
    return () => {
      gone = true;
      resize.disconnect();
      removeEventListener('themechange', repaint);
      for (const { marker, icon } of markers.values()) {
        void unmount(icon);
        marker.remove();
      }
      cancelAnimationFrame(drawFrame);
      m?.remove();
      map = null;
    };
  });

  // Settings that change the style.
  let lastStyle = '';
  $effect(() => {
    const key = JSON.stringify({ ...styleOptions, rasterPacks: styleOptions.rasterPacks.map((p) => p.id), contourUrl: null });
    if (!map) return;
    if (lastStyle && key !== lastStyle) restyle(map);
    lastStyle = key;
  });

  $effect(() => {
    if (map) map.setPixelRatio(saver ? 1 : devicePixelRatio);
  });

  $effect(() => {
    // Read every overlay so a change to any redraws.
    void OVERLAYS.map((id) => overlays[id]);
    void ends;
    if (map) applyOverlays(map);
  });

  // Photos, as round thumbnails. Bookkeeping, not state: nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const photoMarkers = new Map<string, { marker: Marker; url: string }>();
  $effect(() => {
    const m = map;
    const wanted = photos;
    if (!m) return;
    void loadMapLibre().then((lib) => {
      const keep = new Set(wanted.map((p) => p.id));
      for (const [id, held] of photoMarkers) {
        if (keep.has(id)) continue;
        held.marker.remove();
        photoMarkers.delete(id);
      }
      for (const ph of wanted) {
        const held = photoMarkers.get(ph.id);
        if (held && held.url === ph.url) {
          held.marker.setLngLat([ph.lon, ph.lat]);
          continue;
        }
        held?.marker.remove();
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'map-photo';
        drop(el, 'is-popping', 0);
        el.setAttribute('aria-label', 'Photo');
        el.style.backgroundImage = `url("${ph.url}")`;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onphotoclick?.(ph.id);
        });
        const marker = new lib.Marker({ element: el, anchor: 'center' }).setLngLat([ph.lon, ph.lat]).addTo(m);
        photoMarkers.set(ph.id, { marker, url: ph.url });
      }
    });
  });

  // Pins, as HTML markers with the category's icon.
  let pinMarkers = new Map<string, { marker: Marker; icon: ReturnType<typeof mount>; key: string }>();
  $effect(() => {
    const m = map;
    const wanted = pins;
    if (!m) return;
    void loadMapLibre().then((lib) => {
      const keep = new Set(wanted.map((p) => p.id));
      for (const [id, held] of pinMarkers) {
        if (keep.has(id)) continue;
        void unmount(held.icon);
        held.marker.remove();
        pinMarkers.delete(id);
      }
      // Pins drop in: those already there one after another, a new one on its own.
      let dropping = 0;
      for (const pin of wanted) {
        const held = pinMarkers.get(pin.id);
        if (held && held.key === `${pin.category}|${pin.name}`) {
          held.marker.setLngLat([pin.lon, pin.lat]);
          continue;
        }
        if (held) {
          // Its kind or name changed: drawn afresh.
          void unmount(held.icon);
          held.marker.remove();
        }
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `map-pin is-${pin.category}`;
        drop(el, 'is-dropping', dropping++);
        el.setAttribute('aria-label', `${CATEGORY[pin.category].label}: ${pin.name}`);
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onpinclick?.(pin.id);
        });
        const icon = mount(Icon, { target: el, props: { name: CATEGORY[pin.category].icon, size: 14 } });
        const marker = new lib.Marker({ element: el, anchor: 'bottom' }).setLngLat([pin.lon, pin.lat]).addTo(m);
        pinMarkers.set(pin.id, { marker, icon, key: `${pin.category}|${pin.name}` });
      }
    });
  });

  let firstFit = true;
  $effect(() => {
    const b = fit;
    if (!map || !b) return;
    const w = Math.abs(b[2] - b[0]);
    const h = Math.abs(b[3] - b[1]);
    const padding = Math.min(56, Math.max(16, (container.clientWidth || 300) / 8));
    if (w < 1e-6 && h < 1e-6) map.jumpTo({ center: [b[0], b[1]], zoom: 15 });
    else map.fitBounds(b, { padding, maxZoom: 16, duration: firstFit ? 0 : 500 });
    firstFit = false;
  });

  // Turned to face the walker while asked; north up again after.
  let turned = false;
  $effect(() => {
    const at = follow;
    if (!map || !at) return;
    if (map.isMoving()) return;
    map.easeTo({ center: at, zoom: Math.max(map.getZoom(), 14), bearing: bearing ?? (turned ? 0 : map.getBearing()), duration: saver ? 0 : 600 });
    turned = bearing !== null;
  });

  export function getMap(): MlMap | null {
    return map;
  }
</script>

<div class="map-view" class:is-still={still} role="region" aria-label={label}>
  <div class="map-canvas" bind:this={container}></div>
  {#if failed}
    <p class="map-failed t-hint">The map couldn’t load on this device. Everything else still works.</p>
  {:else if showBlank && blank}
    {#if blank.online}
      <button type="button" class="notice map-blank" id="mapBlank" onclick={() => ui.open({ kind: 'area' })}>
        <Icon name="cloudOff" size={20} />
        <span class="notice-text">
          <span class="notice-title">No map saved here</span>
          <span class="notice-detail">Download this area to have it with no signal.</span>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>
    {:else}
      <p class="notice map-blank" id="mapBlank" role="status">
        <Icon name="cloudOff" size={20} />
        <span class="notice-text">
          <span class="notice-title">No map saved here</span>
          <span class="notice-detail">Your line and position still show. Download the area from Offline next time there’s a signal.</span>
        </span>
      </p>
    {/if}
  {/if}
  {@render children?.()}
</div>
