// ============================================================
// The battery's level, for the live screen's estimate, from the plugin;
// nothing if it can't say (and the estimate isn't shown).
// ============================================================

import { Footprint } from './native';

export interface BatteryReading {
  /** 0–1. */
  level: number;
  charging: boolean;
}

export async function batteryReading(): Promise<BatteryReading | null> {
  try {
    const b = await Footprint.batteryStatus();
    return { level: b.level / 100, charging: b.charging };
  } catch {
    return null;
  }
}
