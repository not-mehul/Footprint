// ============================================================
// The places a walker looks for on a map, from the OpenMapTiles `poi`
// layer: car parks, toilets, water, shelter, camping, information and
// viewpoints. Each is drawn as a small disc with its icon, made on a
// canvas in the theme's colours and redrawn when the theme changes.
// ============================================================

import type { ExpressionSpecification, Map as MlMap } from 'maplibre-gl';
import type { WaypointCategory } from '../domain/model';
import { ICONS, type IconName } from '../lib/icons';
import { token } from '../platform/theme';

export type PoiKind = 'parking' | 'toilets' | 'water' | 'shelter' | 'hut' | 'camp' | 'signpost' | 'info' | 'viewpoint' | 'picnic';

interface PoiDef {
  icon: IconName;
  /** What it's called on its card. */
  label: string;
  /** The kind of pin it becomes. */
  pin: WaypointCategory;
}

export const POIS: Record<PoiKind, PoiDef> = {
  parking: { icon: 'squareParking', label: 'Car park', pin: 'trailhead' },
  toilets: { icon: 'toilet', label: 'Toilets', pin: 'general' },
  water: { icon: 'droplet', label: 'Drinking water', pin: 'water' },
  shelter: { icon: 'house', label: 'Shelter', pin: 'camp' },
  hut: { icon: 'house', label: 'Hut', pin: 'camp' },
  camp: { icon: 'tent', label: 'Campsite', pin: 'camp' },
  signpost: { icon: 'signpost', label: 'Signpost', pin: 'trailhead' },
  info: { icon: 'info', label: 'Information', pin: 'trailhead' },
  viewpoint: { icon: 'eye', label: 'Viewpoint', pin: 'viewpoint' },
  picnic: { icon: 'utensils', label: 'Picnic site', pin: 'general' },
};

/** OpenStreetMap's tags (OpenMapTiles `subclass`), by what Footprint calls them. */
const SUBCLASSES: Record<string, PoiKind> = {
  parking: 'parking',
  toilets: 'toilets',
  drinking_water: 'water',
  shelter: 'shelter',
  alpine_hut: 'hut',
  wilderness_hut: 'hut',
  camp_site: 'camp',
  guidepost: 'signpost',
  board: 'info',
  map: 'info',
  office: 'info',
  viewpoint: 'viewpoint',
  picnic_site: 'picnic',
};

/** A finer name for some, where the tag says more than the kind does. */
const LABELS: Record<string, string> = {
  wilderness_hut: 'Bothy or wilderness hut',
  alpine_hut: 'Mountain hut',
  board: 'Information board',
  map: 'Map board',
  office: 'Visitor information',
};

export function poiKind(subclass: unknown): PoiKind | null {
  return typeof subclass === 'string' ? (SUBCLASSES[subclass] ?? null) : null;
}

export function poiLabel(subclass: unknown): string {
  const kind = poiKind(subclass);
  if (typeof subclass === 'string' && LABELS[subclass]) return LABELS[subclass];
  return kind ? POIS[kind].label : 'Place';
}

export const POI_IMAGE = 'fp-poi-';
export const POI_SUBCLASSES = Object.keys(SUBCLASSES);

/** The style expression naming each feature's image. */
export const poiImageExpression = (): ExpressionSpecification =>
  ['concat', POI_IMAGE, ['match', ['get', 'subclass'], ...Object.entries(SUBCLASSES).flat(), 'info']] as unknown as ExpressionSpecification;

const SIZE = 52;

function draw(kind: PoiKind): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d')!;
  const r = SIZE / 2 - 3;
  g.beginPath();
  g.arc(SIZE / 2, SIZE / 2, r, 0, Math.PI * 2);
  g.fillStyle = token('--bg-grad-mid');
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = token('--accent-sage');
  g.stroke();
  // The icon: 24 units drawn 28 px across in the middle.
  const scale = 28 / 24;
  g.save();
  g.translate((SIZE - 28) / 2, (SIZE - 28) / 2);
  g.scale(scale, scale);
  g.strokeStyle = token('--text-heading');
  g.lineWidth = 2.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [tag, attrs] of ICONS[POIS[kind].icon]) {
    if (tag === 'path') g.stroke(new Path2D((attrs as { d: string }).d));
    else {
      const { cx, cy, r: cr } = attrs as { cx: number; cy: number; r: number };
      g.beginPath();
      g.arc(cx, cy, cr, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
  return g.getImageData(0, 0, SIZE, SIZE);
}

/** Adds (or, after a theme change, redraws) one POI image. */
export function addPoiImage(m: MlMap, id: string): void {
  const kind = id.slice(POI_IMAGE.length) as PoiKind;
  if (!POIS[kind]) return;
  const data = draw(kind);
  if (m.hasImage(id)) m.updateImage(id, data);
  else m.addImage(id, data, { pixelRatio: 2 });
}

/** Redraws the POI images already on a map in the current theme. */
export function repaintPoiImages(m: MlMap): void {
  for (const kind of Object.keys(POIS)) {
    const id = `${POI_IMAGE}${kind}`;
    if (m.hasImage(id)) addPoiImage(m, id);
  }
}
