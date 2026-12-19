import { describe, expect, it } from 'vitest';
import { exifTime, placeAt, readExif } from '../../src/domain/exif';

/** A tiny JPEG with an EXIF record: a time with its offset, and a GPS position. */
function jpeg(little: boolean): ArrayBuffer {
  const bytes: number[] = [];
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (little ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  // TIFF: header (8), IFD0 at 8 with 2 entries (2 + 24 + 4 = 30) → 38; Exif IFD at 38 with 2 entries → 68; GPS IFD at 68 with 4 entries (2 + 48 + 4) → 122; data after.
  const data: number[] = [];
  const dataStart = 122;
  const put = (b: number[]) => {
    const at = dataStart + data.length;
    data.push(...b);
    return at;
  };
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const when = put(ascii('2026:06:01 08:14:05'));
  const zone = put(ascii('+01:00'));
  const lat = put([...u32(57), ...u32(1), ...u32(7), ...u32(1), ...u32(3000), ...u32(100)]);
  const lon = put([...u32(3), ...u32(1), ...u32(39), ...u32(1), ...u32(3600), ...u32(100)]);
  const entry = (tag: number, type: number, count: number, value: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...value, ...Array(4 - value.length).fill(0)];
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8),
    ...u16(2), ...entry(0x8769, 4, 1, u32(38)), ...entry(0x8825, 4, 1, u32(68)), ...u32(0),
    ...u16(2), ...entry(0x9003, 2, 20, u32(when)), ...entry(0x9011, 2, 7, u32(zone)), ...u32(0),
    ...u16(4), ...entry(0x0001, 2, 2, [0x4e, 0]), ...entry(0x0002, 5, 3, u32(lat)), ...entry(0x0003, 2, 2, [0x57, 0]), ...entry(0x0004, 5, 3, u32(lon)), ...u32(0),
    ...data,
  ];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  bytes.push(0xff, 0xd8, 0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1, 0xff, 0xd9);
  return new Uint8Array(bytes).buffer;
}

describe('photo facts', () => {
  it('reads the time and the position, either byte order', () => {
    for (const little of [true, false]) {
      const f = readExif(jpeg(little));
      expect(f.takenAt).toBe(Date.UTC(2026, 5, 1, 7, 14, 5));
      expect(f.latitude).toBeCloseTo(57 + 7 / 60 + 30 / 3600, 6);
      expect(f.longitude).toBeCloseTo(-(3 + 39 / 60 + 36 / 3600), 6);
    }
  });

  it('says nothing about a file that is not a JPEG with a record', () => {
    expect(readExif(new Uint8Array([1, 2, 3, 4]).buffer)).toEqual({ takenAt: null, latitude: null, longitude: null });
    expect(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer).takenAt).toBeNull();
  });

  it('reads a time with no offset as local time', () => {
    expect(exifTime('2026:06:01 08:14:05')).toBe(new Date(2026, 5, 1, 8, 14, 5).getTime());
    expect(exifTime('0000:00:00 00:00:00')).toBeNull();
  });

  it('places a photo on the track by its time', () => {
    const pts = [
      { timestamp: 0, latitude: 57, longitude: -3 },
      { timestamp: 10_000, latitude: 57.01, longitude: -3 },
    ];
    expect(placeAt(pts, 5_000)![0]).toBeCloseTo(57.005, 6);
    expect(placeAt(pts, 10_000 + 3_600_000)).toBeNull();
  });
});
