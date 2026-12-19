import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { distance, lineLength } from '../../src/domain/geo';
import { fromMercator, parseTrailDetail, parseTrailList, toMercatorBox } from '../../src/domain/waymarked';
import { parseForecast, weatherWarning, weatherWords } from '../../src/domain/weather';
import { parsePhoton } from '../../src/online/photon';

const relation = JSON.parse(readFileSync(new URL('../e2e/fixtures/waymarked-relation.json', import.meta.url), 'utf8'));

describe('Waymarked Trails', () => {
  it('reads web-mercator both ways', () => {
    const [x, y] = toMercatorBox([-3.66, 57.12, -3.66, 57.12]);
    const [lon, lat] = fromMercator(x, y);
    expect(lon).toBeCloseTo(-3.66, 5);
    expect(lat).toBeCloseTo(57.12, 5);
  });

  it('lists the routes in an area', () => {
    const list = parseTrailList({ results: [{ type: 'relation', id: 1, name: 'Dava Way', group: 'NAT', itinerary: ['Grantown', 'Forres'] }, { type: 'way', id: 2 }] });
    expect(list).toEqual([{ id: 1, name: 'Dava Way', group: 'NAT', itinerary: 'Grantown – Forres' }]);
  });

  it('joins a route’s ways into one line, in order', () => {
    const t = parseTrailDetail(relation)!;
    expect(t.name).toBe('Aviemore Orbital');
    const len = lineLength(t.coordinates);
    // Within a few per cent of Waymarked Trails' own measure.
    expect(Math.abs(len - t.length) / t.length).toBeLessThan(0.05);
    // Near Aviemore, and no jumps bigger than a short gap.
    const [lon, lat] = t.coordinates[0]!;
    expect(distance(lat, lon, 57.19, -3.83)).toBeLessThan(5000);
    for (let i = 1; i < t.coordinates.length; i++) {
      const a = t.coordinates[i - 1]!;
      const b = t.coordinates[i]!;
      expect(distance(a[1], a[0], b[1], b[0])).toBeLessThan(800);
    }
  });

  it('turns round a way mapped the other way', () => {
    const w = (coords: number[][]) => ({ geometry: { type: 'LineString', coordinates: coords } });
    const t = parseTrailDetail({ id: 5, name: 'T', route: { route_type: 'route', main: [{ route_type: 'linear', ways: [w([[0, 0], [100, 0]]), w([[200, 0], [100, 0]]), w([[200, 0], [300, 0]])] }] } })!;
    const xs = t.coordinates.map((c) => c[0]);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(t.coordinates).toHaveLength(4);
  });
});

describe('weather', () => {
  const answer = [
    { elevation: 230, daily: { time: ['2026-12-19', '2026-12-20'], weather_code: [3, 95], temperature_2m_max: [6, 4], temperature_2m_min: [1, -1], precipitation_probability_max: [40, 90], wind_speed_10m_max: [20, 50], wind_gusts_10m_max: [40, 80] } },
    { elevation: 1300, daily: { time: ['2026-12-19'], weather_code: [71], temperature_2m_max: [-2], temperature_2m_min: [-6], precipitation_probability_max: [null], wind_speed_10m_max: [60], wind_gusts_10m_max: [90] } },
  ];

  it('reads a forecast for several places', () => {
    const f = parseForecast(answer);
    expect(f).toHaveLength(2);
    expect(f[0]!.days[1]!.code).toBe(95);
    expect(f[1]!.elevation).toBe(1300);
    expect(f[1]!.days[0]!.rain).toBeNull();
    expect(parseForecast({ error: true, reason: 'limit' })).toEqual([]);
  });

  it('words it, and warns', () => {
    expect(weatherWords(71).words).toBe('Snow');
    expect(weatherWords(95).icon).toBe('cloudLightning');
    const f = parseForecast(answer);
    expect(weatherWarning(f[0]!.days[0]!)).toBeNull();
    expect(weatherWarning(f[0]!.days[1]!)).toBe('Thunderstorms forecast.');
    expect(weatherWarning(f[1]!.days[0]!)).toMatch(/Gale/);
  });
});

describe('place search', () => {
  it('reads Photon’s answer', () => {
    const p = parsePhoton({
      features: [
        { geometry: { type: 'Point', coordinates: [-3.644, 57.117] }, properties: { name: 'Cairn Gorm', osm_value: 'peak', county: 'Highland', state: 'Scotland', country: 'United Kingdom' } },
        { geometry: { type: 'Point', coordinates: [-3.8, 57.2] }, properties: { name: 'Aviemore', extent: [-3.85, 57.21, -3.79, 57.17], country: 'United Kingdom' } },
      ],
    });
    expect(p[0]).toMatchObject({ name: 'Cairn Gorm', where: 'Highland, Scotland, United Kingdom', kind: 'peak' });
    expect(p[1]!.extent).toEqual([-3.85, 57.17, -3.79, 57.21]);
  });
});
