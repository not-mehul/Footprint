import { describe, expect, it } from 'vitest';
import { detectFormat, fileName, guessCategory, hasTimes, ImportError, joinLines, parseTrackFile, routeToGeoJson, routeToGpx, sessionToGeoJson, sessionToGpx } from '../../src/domain/formats';
import type { PlannedRoute, Session, Waypoint } from '../../src/domain/model';
import { parseXml } from '../../src/domain/xml';
import { walk } from './fixtures';

const GPX = `<?xml version="1.0"?>
<!-- exported by a watch -->
<gpx version="1.1" creator="Watch" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Ridge &amp; Valley</name></metadata>
  <wpt lat="46.1" lon="8.1"><ele>1500</ele><name>Spring</name><desc>Cold &lt;and&gt; clear</desc><sym>Drinking Water</sym></wpt>
  <wpt lat="46.2" lon="8.2"><name>Summit cairn</name></wpt>
  <wpt lat="999" lon="8.2"><name>Broken</name></wpt>
  <trk><name>Day 1</name><trkseg>
    <trkpt lat="46.0" lon="8.0"><ele>1000</ele><time>2026-05-03T08:00:00Z</time></trkpt>
    <trkpt lat="46.001" lon="8.0"><ele>1010</ele><time>2026-05-03T08:01:00Z</time></trkpt>
  </trkseg><trkseg>
    <trkpt lat="46.002" lon="8.0"><time>2026-05-03T08:05:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

describe('xml', () => {
  it('reads namespaces, entities, CDATA and survives junk', () => {
    const doc = parseXml('<a:root x="1 &amp; 2"><![CDATA[<raw>]]><b/>&#65;&#x42;</a:root><unclosed><c>');
    const root = doc.children[0]!;
    expect(root.name).toBe('root');
    expect(root.attrs.x).toBe('1 & 2');
    expect(root.text).toBe('<raw>AB');
    expect(root.children[0]!.name).toBe('b');
  });
});

describe('formats', () => {
  it('reads GPX tracks, segments and waypoints', () => {
    const r = parseTrackFile('ridge.gpx', GPX);
    expect(r.name).toBe('Ridge & Valley');
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]!.coordinates[0]).toEqual([8, 46, 1000]);
    expect(r.lines[1]!.coordinates[0]).toEqual([8, 46.002]);
    expect(r.waypoints).toHaveLength(2);
    expect(r.waypoints[0]).toMatchObject({ name: 'Spring', note: 'Cold <and> clear', category: 'water', elevationMeters: 1500 });
    expect(r.waypoints[1]!.category).toBe('viewpoint');
    expect(hasTimes(r)).toBe(true);
    expect(joinLines(r.lines)).toHaveLength(3);
  });

  it('reads KML lines, gx:Track and pins', () => {
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Loop</name>
      <Placemark><name>Path</name><LineString><coordinates>8,46,100 8.001,46.001,110
      8.002,46.002</coordinates></LineString></Placemark>
      <Placemark><name>Camp spot</name><Point><coordinates>8.1,46.1</coordinates></Point></Placemark>
      <Placemark><gx:Track><when>2026-01-01T00:00:00Z</when><when>2026-01-01T00:00:10Z</when><gx:coord>8 46 5</gx:coord><gx:coord>8.0001 46.0001 6</gx:coord></gx:Track></Placemark>
    </Document></kml>`;
    const r = parseTrackFile('loop.kml', kml);
    expect(r.name).toBe('Loop');
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]!.coordinates).toHaveLength(3);
    expect(r.lines[1]!.times[1]).toBe(Date.parse('2026-01-01T00:00:10Z'));
    expect(r.waypoints[0]).toMatchObject({ name: 'Camp spot', category: 'camp' });
  });

  it('reads GeoJSON lines and points', () => {
    const r = parseTrackFile(
      'x.geojson',
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { name: 'Trail' }, geometry: { type: 'MultiLineString', coordinates: [[[8, 46], [8.1, 46.1]], [[8.2, 46.2], [8.3, 46.3, 900]]] } },
          { type: 'Feature', properties: { name: 'Hut', category: 'camp' }, geometry: { type: 'Point', coordinates: [8, 46] } },
          { type: 'Feature', geometry: null },
        ],
      }),
    );
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]!.coordinates[1]).toEqual([8.3, 46.3, 900]);
    expect(r.waypoints[0]!.category).toBe('camp');
  });

  it('refuses what it cannot read', () => {
    expect(() => parseTrackFile('a.txt', 'hello')).toThrow(ImportError);
    expect(() => parseTrackFile('a.gpx', '<gpx></gpx>')).toThrow(ImportError);
    expect(() => parseTrackFile('a.geojson', '{nope')).toThrow(ImportError);
    expect(detectFormat('track', '<?xml?><gpx>')).toBe('gpx');
  });

  it('guesses categories', () => {
    expect(guessCategory('Campground')).toBe('camp');
    expect(guessCategory('Danger Area')).toBe('hazard');
    expect(guessCategory('Trail Head')).toBe('trailhead');
    expect(guessCategory('Bench')).toBe('general');
  });

  const session: Session = {
    id: 's', name: 'Hill <repeats>', type: 'run', status: 'done', startTime: 1_700_000_000_000, endTime: 1_700_000_600_000,
    totalDistanceMeters: 1800, movingTimeMs: 600_000, elapsedTimeMs: 600_000, elevationGainMeters: 10, elevationLossMeters: 0,
    routeId: null, syncedToHealthConnect: false, barometric: false, note: '', updatedAt: 0,
  };
  const wpt: Waypoint = { id: 'w', sessionId: 's', routeId: null, name: 'Tap', note: 'Works', category: 'water', latitude: 51.5, longitude: -0.12, elevationMeters: 20, createdAt: 1_700_000_100_000, updatedAt: 0 };

  it('writes GPX that reads back the same', () => {
    const pts = [...walk({ seconds: 20 }), ...walk({ seconds: 20, segment: 1, t0: 1_700_000_100_000 })];
    const gpx = sessionToGpx(session, pts, [wpt]);
    expect(gpx).toContain('<type>running</type>');
    expect(gpx).toContain('Hill &lt;repeats&gt;');
    const back = parseTrackFile('out.gpx', gpx);
    expect(back.name).toBe('Hill <repeats>');
    expect(back.lines).toHaveLength(2);
    expect(back.lines[0]!.coordinates).toHaveLength(21);
    expect(back.lines[0]!.times[0]).toBe(pts[0]!.timestamp);
    expect(back.waypoints[0]).toMatchObject({ name: 'Tap', category: 'water' });
  });

  it('writes GeoJSON that reads back the same', () => {
    const pts = walk({ seconds: 10 });
    const back = parseTrackFile('out.geojson', sessionToGeoJson(session, pts, [wpt]));
    expect(back.lines[0]!.coordinates).toHaveLength(11);
    expect(back.lines[0]!.times[3]).toBe(pts[3]!.timestamp);
    expect(back.waypoints).toHaveLength(1);
    const route: PlannedRoute = { id: 'r', name: 'R', source: 'planned', distanceMeters: 1, elevationGainMeters: 0, elevationLossMeters: 0, coordinates: [[8, 46, 5], [8.1, 46.1]], plan: null, createdAt: 0, updatedAt: 0 };
    expect(parseTrackFile('r.gpx', routeToGpx(route, [])).lines[0]!.coordinates).toEqual([[8, 46, 5], [8.1, 46.1]]);
    expect(parseTrackFile('r.json', routeToGeoJson(route, [])).lines[0]!.coordinates).toHaveLength(2);
  });

  it('makes safe file names', () => {
    expect(fileName('a/b:c', new Date(2026, 4, 3).getTime(), 'gpx')).toBe('a b c 2026-05-03.gpx');
  });
});
