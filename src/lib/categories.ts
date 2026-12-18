// The kinds of pin, each with its icon and a line for its choice card.

import type { WaypointCategory } from '../domain/model';
import type { IconName } from './icons';

export const CATEGORY: Record<WaypointCategory, { label: string; icon: IconName; text: string }> = {
  water: { label: 'Water', icon: 'droplet', text: 'A spring, a tap, a stream to filter.' },
  camp: { label: 'Camp', icon: 'tent', text: 'A pitch, a shelter, a hut.' },
  hazard: { label: 'Hazard', icon: 'triangleAlert', text: 'Washout, loose rock, a dog to mind.' },
  viewpoint: { label: 'Viewpoint', icon: 'eye', text: 'Somewhere worth stopping.' },
  trailhead: { label: 'Trailhead', icon: 'signpost', text: 'Where the walk starts or parks.' },
  general: { label: 'Note', icon: 'mapPin', text: 'Anything else to remember.' },
};
