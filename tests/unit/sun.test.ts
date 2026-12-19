import { describe, expect, it } from 'vitest';
import { isDark, nextSunset, sunTimes } from '../../src/domain/sun';

const hm = (t: number | null) => (t === null ? null : new Date(t).toISOString().slice(11, 16));

describe('sun', () => {
  it('gives sunrise and sunset in Edinburgh at midsummer and midwinter (UTC)', () => {
    // Published times: 21 June 2026 about 03:26 and 21:03 UTC; 21 December about 08:42 and 15:40 UTC.
    const june = sunTimes(Date.UTC(2026, 5, 21, 12), 55.95, -3.19);
    expect(hm(june.sunrise)).toMatch(/^03:2[3-9]$/);
    expect(hm(june.sunset)).toMatch(/^21:0[0-6]$/);
    const dec = sunTimes(Date.UTC(2026, 11, 21, 12), 55.95, -3.19);
    expect(hm(dec.sunrise)).toMatch(/^08:(39|4[0-5])$/);
    expect(hm(dec.sunset)).toMatch(/^15:(3[7-9]|4[0-3])$/);
  });

  it('knows the sun doesn’t set at midsummer far north', () => {
    const t = sunTimes(Date.UTC(2026, 5, 21, 12), 78.2, 15.6);
    expect(t.sunset).toBeNull();
    expect(nextSunset(Date.UTC(2026, 5, 21, 12), 78.2, 15.6)).toBeNull();
  });

  it('finds the next sunset, and whether it is dark', () => {
    const noon = Date.UTC(2026, 11, 21, 12);
    expect(hm(nextSunset(noon, 55.95, -3.19))).toMatch(/^15:/);
    expect(isDark(noon, 55.95, -3.19)).toBe(false);
    expect(isDark(Date.UTC(2026, 11, 21, 20), 55.95, -3.19)).toBe(true);
    // After today's sunset, the next one is tomorrow's.
    expect(nextSunset(Date.UTC(2026, 11, 21, 18), 55.95, -3.19)! - noon).toBeGreaterThan(86_400_000 / 2);
  });
});
