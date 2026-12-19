// The battery's readings while recording, kept for the session (across
// leaving the live screen and coming back), a reading a minute.

import { batteryLeftMs, type Reading } from '../domain/battery';
import { batteryReading } from '../platform/battery';

class BatteryWatch {
  private session: string | null = null;
  private readings: Reading[] = [];
  /** Milliseconds left at the recent rate, or null. */
  leftMs = $state<number | null>(null);

  async sample(sessionId: string): Promise<void> {
    if (sessionId !== this.session) {
      this.session = sessionId;
      this.readings = [];
      this.leftMs = null;
    }
    const r = await batteryReading();
    if (!r) return;
    const last = this.readings[this.readings.length - 1];
    if (last && Date.now() - last.t < 50_000) return;
    this.readings = [...this.readings.slice(-120), { t: Date.now(), level: r.level, charging: r.charging }];
    this.leftMs = batteryLeftMs(this.readings);
  }
}

export const battery = new BatteryWatch();
