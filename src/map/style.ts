// ============================================================
// Footprint's topo map, as a MapLibre style built from the dusk-dawn
// tokens (style.md §3.7, §10): land the colour of the panels, water the
// one cool note, contours and hillshade from the terrain tiles, trails
// drawn so they read before roads do. Colours are read live, so the
// map is rebuilt in the other palette on `themechange`.
// ============================================================

import type { ExpressionSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import type { MapPack } from '../domain/model';
import { token } from '../platform/theme';
import { contourThresholds } from './dem';
import { DEM_MAX_ZOOM, FONTS, PROTOCOL, VECTOR_MAX_ZOOM } from './tilecache';

export interface StyleOptions {
  contours: boolean;
  hillshade: boolean;
  terrain3d: boolean;
  imperial: boolean;
  rasterPacks: readonly MapPack[];
  /** The URL maplibre-contour answers for contour tiles, or null without one. */
  contourUrl: ((imperial: boolean) => string) | null;
}

/** The GeoJSON sources every map has, empty until something is drawn in them. */
export const OVERLAYS = ['route', 'track', 'plan', 'area', 'position', 'trail-hint'] as const;
export type Overlay = (typeof OVERLAYS)[number];

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

/** Palette, read from the page's current theme. */
function palette() {
  const rgba = (triple: string, a: number) => `rgba(${token(triple)}, ${a})`;
  const strength = Number(token('--shadow-strength')) || 1;
  return {
    land: token('--map-land'),
    water: token('--map-water'),
    coast: token('--map-coast'),
    grid: token('--map-grid'),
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
    wood: rgba('--accent-sage-rgb', 0.16),
    grass: rgba('--accent-sage-rgb', 0.07),
    park: rgba('--accent-sage-rgb', 0.1),
    rock: rgba('--cream-rgb', 0.06),
    town: rgba('--cream-rgb', 0.05),
    building: rgba('--cream-rgb', 0.1),
    contourMinor: rgba('--accent-amber-rgb', 0.2),
    contourMajor: rgba('--accent-amber-rgb', 0.42),
    shadow: rgba('--shadow-rgb', 0.55 * strength),
    highlight: rgba('--cream-rgb', 0.07),
    accuracy: rgba('--accent-bright-rgb', 0.16),
    areaFill: rgba('--accent-amber-rgb', 0.1),
    routeGlow: rgba('--accent-sage-rgb', 0.35),
  };
}

const zoomed = (stops: [number, number][]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
const cls = (...names: string[]): ExpressionSpecification => ['match', ['get', 'class'], names, true, false];

export function buildStyle(opts: StyleOptions): StyleSpecification {
  const c = palette();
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
  if (opts.hillshade) {
    layers.push({
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      maxzoom: 16,
      paint: { 'hillshade-shadow-color': c.shadow, 'hillshade-highlight-color': c.highlight, 'hillshade-accent-color': c.shadow, 'hillshade-exaggeration': 0.35 },
    });
  }
  layers.push(
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water } },
    { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': c.water, 'line-width': zoomed([[8, 0.5], [14, 1.6], [18, 4]]) } },
  );
  if (opts.contours && opts.contourUrl) {
    layers.push(
      {
        id: 'contour-minor',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['==', ['get', 'level'], 0],
        paint: { 'line-color': c.contourMinor, 'line-width': 0.7 },
      },
      {
        id: 'contour-major',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['>', ['get', 'level'], 0],
        paint: { 'line-color': c.contourMajor, 'line-width': 1.2 },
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
      paint: { 'line-color': c.border, 'line-width': zoomed([[11, 0.6], [14, 2], [18, 8]]) },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('motorway', 'trunk', 'primary', 'secondary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.faint, 'line-width': zoomed([[6, 0.6], [12, 1.8], [18, 12]]) },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: cls('rail', 'transit'),
      paint: { 'line-color': c.faint, 'line-width': 1, 'line-dasharray': [4, 3] },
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
      paint: { 'line-color': c.muted, 'line-width': zoomed([[11, 0.8], [15, 1.8], [18, 3]]), 'line-dasharray': [2.5, 1.5] },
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
            paint: { 'text-color': c.dim, 'text-halo-color': c.land, 'text-halo-width': 1.4 },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: 'water-name',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'water_name',
      layout: { 'text-field': nameField, 'text-font': [FONTS[1]], 'text-size': 12 },
      paint: { 'text-color': c.dim, 'text-halo-color': c.water, 'text-halo-width': 1 },
    },
    {
      id: 'trail-name',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: { 'symbol-placement': 'line', 'text-field': nameField, 'text-font': [FONTS[1]], 'text-size': 11 },
      paint: { 'text-color': c.dim, 'text-halo-color': c.land, 'text-halo-width': 1.4 },
    },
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
      paint: { 'text-color': c.body, 'text-halo-color': c.land, 'text-halo-width': 1.4 },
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
      paint: { 'text-color': c.heading, 'text-halo-color': c.land, 'text-halo-width': 1.6 },
    },
    // ---- Footprint's own drawing, over the map ----
    { id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': c.areaFill } },
    { id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': c.amber, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
    {
      id: 'route-glow',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.routeGlow, 'line-width': zoomed([[8, 5], [16, 12]]) },
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.sage, 'line-width': zoomed([[8, 2], [16, 4]]) },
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
      paint: { 'circle-radius': 7, 'circle-color': c.page, 'circle-stroke-color': c.route, 'circle-stroke-width': 2.5 },
    },
    {
      id: 'track-casing',
      type: 'line',
      source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.page, 'line-width': zoomed([[8, 4], [16, 8]]) },
    },
    {
      id: 'track-line',
      type: 'line',
      source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.route, 'line-width': zoomed([[8, 2.5], [16, 5]]) },
    },
    {
      id: 'trail-hint',
      type: 'circle',
      source: 'trail-hint',
      paint: { 'circle-radius': 6, 'circle-color': c.sage, 'circle-stroke-color': c.page, 'circle-stroke-width': 2 },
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
