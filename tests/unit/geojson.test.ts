import { describe, expect, it } from 'vitest';
import { endsOf, line, lines, partialLines } from '../../src/map/geojson';

describe('start and finish markers', () => {
  it('marks a line’s start and finish', () => {
    const fc = endsOf(line([[-3.66, 57.12], [-3.6, 57.15]]), 'both');
    expect(fc.features.map((f) => f.properties.kind)).toEqual(['finish', 'start']);
  });

  it('marks a loop once, where it starts and ends', () => {
    const fc = endsOf(line([[-3.66, 57.12], [-3.6, 57.15], [-3.6601, 57.1201]]), 'both');
    expect(fc.features.map((f) => f.properties.kind)).toEqual(['loop']);
  });

  it('marks only the start of a line still being drawn, across segments', () => {
    const fc = endsOf(lines([[[-3.66, 57.12], [-3.65, 57.12]], [[-3.64, 57.12], [-3.63, 57.12]]]), 'start');
    expect(fc.features).toHaveLength(1);
    expect((fc.features[0]!.geometry as GeoJSON.Point).coordinates).toEqual([-3.66, 57.12]);
  });

  it('marks nothing when asked not to, or with no line', () => {
    expect(endsOf(line([[0, 0], [1, 1]]), 'none').features).toHaveLength(0);
    expect(endsOf(undefined, 'both').features).toHaveLength(0);
  });
});

describe('partialLines', () => {
  const two = lines([
    [
      [0, 0],
      [0, 1],
    ],
    [
      [0, 1],
      [0, 3],
    ],
  ]);
  const coords = (fc: ReturnType<typeof lines>) => fc.features.map((f) => (f.geometry.type === 'LineString' ? f.geometry.coordinates : []));

  it('cuts at a share of the whole length, across lines', () => {
    expect(coords(partialLines(two, 0.5))).toEqual([
      [
        [0, 0],
        [0, 1],
      ],
      [
        [0, 1],
        [0, 1.5],
      ],
    ]);
    expect(coords(partialLines(two, 1 / 6))).toEqual([
      [
        [0, 0],
        [0, 0.5],
      ],
    ]);
  });

  it('is nothing at the start and the whole at the end', () => {
    expect(partialLines(two, 0).features).toHaveLength(0);
    expect(partialLines(two, 1)).toBe(two);
  });
});
