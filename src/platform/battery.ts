// ============================================================
// The battery's level, for the live screen's estimate: from the plugin on
// the phone, from the Battery Status API where a browser has it, else
// nothing (and the estimate isn't shown).
// ============================================================

import { Footprint, isNative } from './native';

export interface BatteryReading {
  /** 0–1. */
  level: number;
  charging: boolean;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

export async function batteryReading(): Promise<BatteryReading | null> {
  try {
    if (isNative()) {
      const b = await Footprint.batteryStatus();
      return { level: b.level / 100, charging: b.charging };
    }
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (!nav.getBattery) return null;
    const b = await nav.getBattery();
    return { level: b.level, charging: b.charging };
  } catch {
    return null;
  }
}
