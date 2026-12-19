// ============================================================
// Footprint's topo map, as a MapLibre style built from the dusk-dawn
// tokens (style.md §3.7, §10): land the colour of the panels, water the
// one cool note, contours and hillshade from the terrain tiles, trails
// drawn so they read before roads do. Colours are read live, so the
// map is rebuilt in the other palette on `themechange`.
// ============================================================

import type { ExpressionSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import type { MapPack } from '../domain/model';
import tokens from 'dusk-dawn/tokens.json';
import { token } from '../platform/theme';
import { contourThresholds } from './dem';
import { poiImageExpression, POI_SUBCLASSES } from './pois';
import { DEM_MAX_ZOOM, FONTS, PROTOCOL, SAT_ATTRIBUTION, SAT_MAX_ZOOM, VECTOR_MAX_ZOOM } from './tilecache';

export interface StyleOptions {
  contours: boolean;
  hillshade: boolean;
  terrain3d: boolean;
  imperial: boolean;
  /** Satellite imagery under the lines and labels, in place of the topo colours. */
  satellite: boolean;
  /** Car parks, water, shelters and the like. */
  pois: boolean;
  rasterPacks: readonly MapPack[];
  /** The URL maplibre-contour answers for contour tiles, or null without one. */
  contourUrl: ((imperial: boolean) => string) | null;
}

/** The GeoJSON sources every map has, empty until something is drawn in them. */
export const OVERLAYS = ['saved', 'heat', 'route', 'track', 'plan', 'area', 'ends', 'cursor', 'position', 'trail-hint'] as const;

/** The chevron drawn along lines, added to each map as an SDF image (see MapView). */
/** The cone on the position dot, pointing where the phone faces (an SDF image MapView draws). */
export const CONE = 'fp-cone';
export const ARROW = 'fp-arrow';
export type Overlay = (typeof OVERLAYS)[number];

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

/**
 * Palette, read from the page's current theme. Dusk and Dawn are tuned apart
 * (style.md §10): Dusk keeps its land dark and lets wood and shading whisper,
 * so the line and the trails carry the map; Dawn, on paper, needs stronger
 * shading, water and trails to read at all in daylight.
 */
function palette() {
  const rgba = (triple: string, a: number) => `rgba(${token(triple)}, ${a})`;
  const dawn = document.documentElement.dataset.theme === 'light';
  return {
    dawn,
    land: token('--map-land'),
    water: token('--map-water'),
    // Streams in the one cool note there is, not near-black cracks in Dusk.
    stream: dawn ? rgba('--accent-sage-rgb', 0.9) : rgba('--accent-sage-rgb', 0.5),
    waterEdge: rgba('--accent-sage-rgb', dawn ? 0.55 : 0.28),
    coast: token('--map-coast'),
    route: token('--map-route'),
    sage: token('--accent-sage'),
    amber: token('--accent-amber'),
    bright: token('--accent-bright'),
    onAccent: token('--on-accent'),
    heading: token('--text-heading'),
    body: token('--text-body'),
    muted: token('--text-muted'),
    dim: token('--text-dim'),
    faint: token('--text-faint'),
    border: token('--border'),
    page: token('--bg-grad-mid'),
    danger: token('--danger'),
    trail: dawn ? token('--text-body') : rgba('--cream-rgb', 0.72),
    roadMinor: dawn ? rgba('--shadow-rgb', 0.16) : rgba('--cream-rgb', 0.16),
    roadMajor: dawn ? rgba('--shadow-rgb', 0.28) : rgba('--cream-rgb', 0.26),
    wood: rgba('--accent-sage-rgb', dawn ? 0.24 : 0.1),
    grass: rgba('--accent-sage-rgb', dawn ? 0.1 : 0.045),
    park: rgba('--accent-sage-rgb', dawn ? 0.12 : 0.06),
    rock: dawn ? rgba('--shadow-rgb', 0.05) : rgba('--cream-rgb', 0.07),
    town: dawn ? rgba('--shadow-rgb', 0.04) : rgba('--cream-rgb', 0.05),
    building: dawn ? rgba('--shadow-rgb', 0.1) : rgba('--cream-rgb', 0.11),
    contourMinor: rgba('--accent-amber-rgb', dawn ? 0.3 : 0.13),
    contourMajor: rgba('--accent-amber-rgb', dawn ? 0.55 : 0.3),
    // Shading: soft in Dusk, where black on brown bands quickly; warmer and stronger on Dawn's paper.
    shadow: dawn ? rgba('--shadow-rgb', 0.3) : rgba('--shadow-rgb', 0.38),
    highlight: dawn ? rgba('--cream-rgb', 0.5) : rgba('--cream-rgb', 0.05),
    shadeAccent: rgba('--accent-amber-rgb', dawn ? 0.08 : 0.03),
    accuracy: rgba('--accent-bright-rgb', 0.16),
    areaFill: rgba('--accent-amber-rgb', 0.1),
    saved: rgba('--accent-sage-rgb', dawn ? 0.55 : 0.5),
    heatLow: rgba('--accent-amber-rgb', 0),
    heatMid: rgba('--accent-amber-rgb', 0.45),
    heatHigh: rgba('--accent-bright-rgb', 0.85),
    parkName: dawn ? token('--accent-sage') : rgba('--accent-sage-rgb', 0.9),
    halo: token('--map-land'),
  };
}

/**
 * Over satellite imagery, which is dark and busy in either theme, lines and
 * labels are drawn light on dark halos, as on Dusk's map.
 */
function overImagery(c: ReturnType<typeof palette>): ReturnType<typeof palette> {
  // Dusk's own cream and shadow, whichever theme is showing: Dawn's are browns.
  const dusk: Record<string, string> = { '--cream-rgb': tokens.rgb['cream-rgb'].dusk, '--shadow-rgb': tokens.rgb['shadow-rgb'].dusk };
  const rgba = (triple: string, a: number) => `rgba(${dusk[triple] ?? token(triple)}, ${a})`;
  return {
    ...c,
    halo: rgba('--shadow-rgb', 0.8),
    heading: rgba('--cream-rgb', 0.98),
    body: rgba('--cream-rgb', 0.92),
    dim: rgba('--cream-rgb', 0.82),
    trail: rgba('--cream-rgb', 0.85),
    roadMinor: rgba('--cream-rgb', 0.3),
    roadMajor: rgba('--cream-rgb', 0.45),
    stream: rgba('--accent-sage-rgb', 0.7),
    parkName: rgba('--accent-sage-rgb', 0.95),
    contourMinor: rgba('--accent-amber-rgb', 0.22),
    contourMajor: rgba('--accent-amber-rgb', 0.45),
    building: rgba('--cream-rgb', 0.08),
  };
}

const zoomed = (stops: [number, number][]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
const cls = (...names: string[]): ExpressionSpecification => ['match', ['get', 'class'], names, true, false];

export function buildStyle(opts: StyleOptions): StyleSpecification {
  const c = opts.satellite ? overImagery(palette()) : palette();
  const sources: Record<string, SourceSpecification> = {
    omt: { type: 'vector', tiles: [`${PROTOCOL}://omt/{z}/{x}/{y}`], maxzoom: VECTOR_MAX_ZOOM, attribution: '© OpenMapTiles © OpenStreetMap contributors' },
    dem: { type: 'raster-dem', tiles: [`${PROTOCOL}://dem/{z}/{x}/{y}`], tileSize: 256, maxzoom: DEM_MAX_ZOOM, encoding: 'terrarium', attribution: 'Terrain: Mapzen, AWS' },
  };
  if (opts.contours && opts.contourUrl) {
    sources.contours = { type: 'vector', tiles: [opts.contourUrl(opts.imperial)], maxzoom: 15 };
  }
  for (const p of opts.rasterPacks) {
    if (p.kind !== 'raster') continue;
    sources[`pack-${p.id}`] = {
      type: 'raster',
      tiles: [`${PROTOCOL}://pack/${p.id}/{z}/{x}/{y}`],
      tileSize: p.tileSize ?? 256,
      minzoom: p.minZoom,
      maxzoom: p.maxZoom,
      ...(p.bounds ? { bounds: p.bounds } : {}),
    };
  }
  if (opts.satellite) {
    sources.sat = { type: 'raster', tiles: [`${PROTOCOL}://sat/{z}/{x}/{y}`], tileSize: 256, maxzoom: SAT_MAX_ZOOM, attribution: SAT_ATTRIBUTION };
  }
  for (const o of OVERLAYS) sources[o] = { type: 'geojson', data: empty() };

  const nameField: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];
  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    { id: 'landcover-wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('wood', 'forest'), paint: { 'fill-color': c.wood } },
    { id: 'landcover-grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('grass', 'farmland', 'wetland'), paint: { 'fill-color': c.grass } },
    { id: 'landcover-rock', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('rock', 'ice', 'sand'), paint: { 'fill-color': c.rock } },
    { id: 'landuse-town', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls('residential', 'commercial', 'industrial', 'retail'), paint: { 'fill-color': c.town } },
    { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': c.park } },
  ];
  // Side-loaded raster maps (a scanned topo sheet, say) lie over the land, under the water and lines.
  for (const p of opts.rasterPacks) if (p.kind === 'raster') layers.push({ id: `pack-${p.id}`, type: 'raster', source: `pack-${p.id}`, paint: { 'raster-opacity': 0.92 } });
  if (opts.satellite) {
    // Toned to sit under the lines: dimmer in Dusk, so the map stays a night map.
    layers.push({
      id: 'satellite',
      type: 'raster',
      source: 'sat',
      paint: c.dawn ? { 'raster-saturation': -0.1 } : { 'raster-brightness-max': 0.78, 'raster-saturation': -0.2 },
    });
  }
  // Imagery has its own shadows; shading on top only muddies it.
  if (opts.hillshade && !opts.satellite) {
    layers.push({
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      maxzoom: 16,
      paint: { 'hillshade-shadow-color': c.shadow, 'hillshade-highlight-color': c.highlight, 'hillshade-accent-color': c.shadeAccent, 'hillshade-exaggeration': c.dawn ? 0.45 : 0.3 },
    });
  }
  layers.push(
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water, 'fill-outline-color': c.waterEdge, 'fill-opacity': opts.satellite ? 0 : 1 } },
    { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.stream, 'line-width': zoomed([[8, 0.4], [14, 1.3], [18, 3.5]]) } },
  );
  if (opts.contours && opts.contourUrl) {
    layers.push(
      {
        id: 'contour-minor',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['==', ['get', 'level'], 0],
        // Minor lines only close in, where they're far enough apart not to band.
        minzoom: 12.5,
        paint: { 'line-color': c.contourMinor, 'line-width': 0.6 },
      },
      {
        id: 'contour-major',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['>', ['get', 'level'], 0],
        paint: { 'line-color': c.contourMajor, 'line-width': zoomed([[10, 0.6], [14, 1.1]]) },
      },
    );
  }
  layers.push(
    { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building } },
    {
      id: 'boundary',
      type: 'line',
      source: 'omt',
      'source-layer': 'boundary',
      filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': c.coast, 'line-width': 1, 'line-dasharray': [3, 2] },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('minor', 'service', 'tertiary', 'pedestrian'),
      minzoom: 11,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.roadMinor, 'line-width': zoomed([[11, 0.6], [14, 2], [18, 8]]) },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('motorway', 'trunk', 'primary', 'secondary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.roadMajor, 'line-width': zoomed([[6, 0.6], [12, 1.8], [18, 12]]) },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('rail', 'transit'),
      paint: { 'line-color': c.roadMajor, 'line-width': 1, 'line-dasharray': [4, 3] },
    },
    {
      // Trails: what a hiker reads the map for. Dashed, and stronger than roads.
      id: 'trail',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('path', 'track'),
      minzoom: 11,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': c.trail, 'line-width': zoomed([[11, 0.8], [15, 1.6], [18, 2.8]]), 'line-dasharray': [2.5, 1.5] },
    },
    ...(opts.contours && opts.contourUrl
      ? [
          {
            id: 'contour-label',
            type: 'symbol',
            source: 'contours',
            'source-layer': 'contours',
            filter: ['>', ['get', 'level'], 0],
            minzoom: 12,
            layout: { 'symbol-placement': 'line', 'text-field': ['to-string', ['get', 'ele']], 'text-font': [FONTS[0]], 'text-size': 10 },
            paint: { 'text-color': c.dim, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      // Everywhere you've been: the recorded tracks as a heatmap, under the labels.
      id: 'heat',
      type: 'heatmap',
      source: 'heat',
      maxzoom: 17,
      paint: {
        'heatmap-radius': zoomed([[5, 3], [10, 6], [15, 14]]),
        'heatmap-intensity': zoomed([[5, 0.6], [12, 1], [16, 1.6]]),
        'heatmap-opacity': 0.85,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, c.heatLow, 0.25, c.heatMid, 1, c.heatHigh],
      },
    },
    {
      id: 'water-name',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'water_name',
      layout: { 'text-field': nameField, 'text-font': [FONTS[1]], 'text-size': 12 },
      paint: { 'text-color': c.dim, 'text-halo-color': c.halo, 'text-halo-width': 1.2 },
    },
    {
      id: 'trail-name',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: { 'symbol-placement': 'line', 'text-field': nameField, 'text-font': [FONTS[1]], 'text-size': 11 },
      paint: { 'text-color': c.dim, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    {
      id: 'park-name',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'park',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['match', ['get', 'class'], ['national_park', 'protected_area', 'nature_reserve', 'park'], true, false]],
      minzoom: 8,
      layout: { 'text-field': nameField, 'text-font': [FONTS[1]], 'text-size': zoomed([[8, 11], [14, 13]]), 'text-max-width': 8, 'text-padding': 12 },
      paint: { 'text-color': c.parkName, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    ...(opts.pois
      ? [
          {
            id: 'poi',
            type: 'symbol',
            source: 'omt',
            'source-layer': 'poi',
            filter: ['match', ['get', 'subclass'], POI_SUBCLASSES, true, false],
            minzoom: 13,
            layout: {
              'icon-image': poiImageExpression(),
              'icon-size': zoomed([[13, 0.75], [16, 1]]),
              'icon-padding': 4,
              'text-field': ['step', ['zoom'], '', 15, nameField],
              'text-font': [FONTS[0]],
              'text-size': 10,
              'text-anchor': 'top',
              'text-offset': [0, 1.2],
              'text-max-width': 8,
              'text-optional': true,
            },
            paint: { 'text-color': c.dim, 'text-halo-color': c.halo, 'text-halo-width': 1.3 },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: 'peak',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'mountain_peak',
      minzoom: 10,
      layout: {
        'text-field': ['format', nameField, {}, '\n', {}, ['to-string', ['get', opts.imperial ? 'ele_ft' : 'ele']], { 'font-scale': 0.85 }],
        'text-font': [FONTS[0]],
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.4],
      },
      paint: { 'text-color': c.body, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    {
      id: 'place',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'place',
      filter: cls('city', 'town', 'village', 'hamlet', 'suburb', 'locality'),
      layout: {
        'text-field': nameField,
        'text-font': [FONTS[0]],
        'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11],
      },
      paint: { 'text-color': c.heading, 'text-halo-color': c.halo, 'text-halo-width': 1.6 },
    },
    // ---- Footprint's own drawing, over the map ----
    // The routes you've saved, faint under everything else you draw; tap one to open it.
    {
      id: 'saved-line',
      type: 'line',
      source: 'saved',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.saved, 'line-width': zoomed([[8, 1.5], [12, 2.5], [16, 4]]) },
    },
    {
      id: 'saved-name',
      type: 'symbol',
      source: 'saved',
      minzoom: 12,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': [FONTS[1]], 'text-size': 11, 'symbol-spacing': 400 },
      paint: { 'text-color': c.sage, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    { id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': c.areaFill } },
    { id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': c.amber, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
    // A route: a solid line on a thin casing in the page colour, so it reads on any ground.
    {
      id: 'route-casing',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.page, 'line-width': zoomed([[8, 5], [12, 6.5], [16, 9.5]]), 'line-opacity': 0.85 },
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.sage, 'line-width': zoomed([[8, 3], [12, 4], [16, 6]]) },
    },
    {
      id: 'plan-line',
      type: 'line',
      source: 'plan',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.route, 'line-width': zoomed([[8, 3], [16, 5]]), 'line-dasharray': ['case', ['==', ['get', 'mode'], 'free'], ['literal', [1.5, 1]], ['literal', [1, 0]]] as unknown as number[] },
    },
    {
      id: 'plan-points',
      type: 'circle',
      source: 'plan',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 10, 8], 'circle-color': ['case', ['boolean', ['get', 'selected'], false], c.route, c.page], 'circle-stroke-color': ['case', ['boolean', ['get', 'selected'], false], c.page, c.route], 'circle-stroke-width': 2.5 },
    },
    {
      id: 'track-casing',
      type: 'line',
      source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.page, 'line-width': zoomed([[8, 5], [12, 6.5], [16, 9.5]]) },
    },
    {
      id: 'track-line',
      type: 'line',
      source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.route, 'line-width': zoomed([[8, 3], [12, 4], [16, 6]]) },
    },
    // Which way a line goes: chevrons along it, so even a loop can be read.
    ...(['route', 'track'] as const).map(
      (src): LayerSpecification => ({
        id: `${src}-arrows`,
        type: 'symbol',
        source: src,
        minzoom: 10,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': zoomed([[10, 50], [16, 100]]),
          'icon-image': ARROW,
          'icon-size': zoomed([[10, 0.75], [16, 1.05]]),
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        // Page-coloured chevrons, outlined in the line's own colour so each sits on it like an arrowhead.
        paint: { 'icon-color': c.page, 'icon-halo-color': src === 'route' ? c.sage : c.route, 'icon-halo-width': 1.6 },
      }),
    ),
    // Where a line starts and finishes: a sage dot and a ringed dark one; a loop's two meet as one.
    {
      id: 'ends-finish',
      type: 'circle',
      source: 'ends',
      filter: ['==', ['get', 'kind'], 'finish'],
      paint: { 'circle-radius': 7, 'circle-color': c.heading, 'circle-stroke-color': c.page, 'circle-stroke-width': 3 },
    },
    {
      id: 'ends-start',
      type: 'circle',
      source: 'ends',
      filter: ['match', ['get', 'kind'], ['start', 'loop'], true, false],
      paint: { 'circle-radius': ['match', ['get', 'kind'], 'loop', 8, 7], 'circle-color': c.sage, 'circle-stroke-color': c.page, 'circle-stroke-width': 3 },
    },
    {
      id: 'ends-loop',
      type: 'circle',
      source: 'ends',
      filter: ['==', ['get', 'kind'], 'loop'],
      paint: { 'circle-radius': 2.5, 'circle-color': c.page },
    },
    {
      id: 'trail-hint',
      type: 'circle',
      source: 'trail-hint',
      paint: { 'circle-radius': 6, 'circle-color': c.sage, 'circle-stroke-color': c.page, 'circle-stroke-width': 2 },
    },
    {
      // Where on the line the finger is, on the elevation profile.
      id: 'cursor',
      type: 'circle',
      source: 'cursor',
      paint: { 'circle-radius': 7, 'circle-color': c.heading, 'circle-stroke-color': c.page, 'circle-stroke-width': 3 },
    },
    {
      id: 'position-accuracy',
      type: 'circle',
      source: 'position',
      paint: {
        'circle-color': c.accuracy,
        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, ['*', ['coalesce', ['get', 'accuracy'], 10], 0.0000085], 22, ['*', ['coalesce', ['get', 'accuracy'], 10], 35]],
        'circle-pitch-alignment': 'map',
      },
    },
    {
      id: 'position-heading',
      type: 'symbol',
      source: 'position',
      filter: ['has', 'heading'],
      layout: {
        'icon-image': CONE,
        'icon-size': 1,
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: { 'icon-color': c.bright, 'icon-opacity': 0.55 },
    },
    {
      id: 'position',
      type: 'circle',
      source: 'position',
      paint: { 'circle-radius': 7, 'circle-color': c.bright, 'circle-stroke-color': c.onAccent, 'circle-stroke-width': 2 },
    },
  );

  const style: StyleSpecification = {
    version: 8,
    glyphs: `${PROTOCOL}://glyphs/{fontstack}/{range}`,
    sources,
    layers,
  };
  if (opts.terrain3d) style.terrain = { source: 'dem', exaggeration: 1.2 };
  return style;
}

export { contourThresholds };
