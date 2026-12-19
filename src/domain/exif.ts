// ============================================================
// When and where a photo was taken, from the camera's record (EXIF) in a
// JPEG: DateTimeOriginal (with its offset where the camera kept one) and
// the GPS position. Only these few tags are read; the photo is made
// again smaller on the way in, so nothing else of the record is kept.
// ============================================================

export interface PhotoFacts {
  /** Epoch ms, or null when the record doesn't say. */
  takenAt: number | null;
  latitude: number | null;
  longitude: number | null;
}

const NONE: PhotoFacts = { takenAt: null, latitude: null, longitude: null };

/** Reads the facts from a JPEG's bytes; nothing is thrown for a file without them. */
export function readExif(buffer: ArrayBuffer): PhotoFacts {
  try {
    return parse(new DataView(buffer));
  } catch {
    return NONE;
  }
}

function parse(view: DataView): PhotoFacts {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return NONE;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    const size = view.getUint16(offset + 2);
    // APP1 with "Exif\0\0".
    if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966 && view.getUint16(offset + 8) === 0) return tiff(view, offset + 10);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    offset += 2 + size;
  }
  return NONE;
}

type Entry = { type: number; count: number; valueOffset: number };

function tiff(view: DataView, start: number): PhotoFacts {
  const little = view.getUint16(start) === 0x4949;
  const u16 = (o: number) => view.getUint16(o, little);
  const u32 = (o: number) => view.getUint32(o, little);
  const ifd = (at: number): Map<number, Entry> => {
    const out = new Map<number, Entry>();
    const n = u16(at);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      out.set(u16(e), { type: u16(e + 2), count: u32(e + 4), valueOffset: e + 8 });
    }
    return out;
  };
  const sizeOf = (type: number) => ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 })[type] ?? 1;
  /** Where an entry's data is: in the entry if it fits in four bytes, else at its offset from the TIFF start. */
  const dataAt = (e: Entry) => (sizeOf(e.type) * e.count <= 4 ? e.valueOffset : start + u32(e.valueOffset));
  const ascii = (e: Entry | undefined) => {
    if (!e) return null;
    const at = dataAt(e);
    let s = '';
    for (let i = 0; i < e.count && at + i < view.byteLength; i++) {
      const c = view.getUint8(at + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const rationals = (e: Entry | undefined) => {
    if (!e || e.type !== 5) return null;
    const at = dataAt(e);
    return Array.from({ length: e.count }, (_, i) => {
      const den = u32(at + i * 8 + 4);
      return den ? u32(at + i * 8) / den : 0;
    });
  };

  const zero = ifd(start + u32(start + 4));
  const exifPtr = zero.get(0x8769);
  const gpsPtr = zero.get(0x8825);
  const exif = exifPtr ? ifd(start + u32(exifPtr.valueOffset)) : new Map<number, Entry>();
  const gps = gpsPtr ? ifd(start + u32(gpsPtr.valueOffset)) : new Map<number, Entry>();

  const when = ascii(exif.get(0x9003)) ?? ascii(zero.get(0x0132));
  const zone = ascii(exif.get(0x9011));
  const takenAt = when ? exifTime(when, zone) : null;

  const lat = rationals(gps.get(0x0002));
  const lon = rationals(gps.get(0x0004));
  const latRef = ascii(gps.get(0x0001));
  const lonRef = ascii(gps.get(0x0003));
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (lat?.length === 3 && lon?.length === 3) {
    latitude = (lat[0]! + lat[1]! / 60 + lat[2]! / 3600) * (latRef === 'S' ? -1 : 1);
    longitude = (lon[0]! + lon[1]! / 60 + lon[2]! / 3600) * (lonRef === 'W' ? -1 : 1);
    if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) || (latitude === 0 && longitude === 0)) latitude = longitude = null;
  }
  return { takenAt, latitude, longitude };
}

/** "2026:06:01 08:14:05", local to the camera unless an offset ("+01:00") is given. */
export function exifTime(text: string, offset: string | null = null): number | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  if (y < 1990) return null;
  const z = offset ? /^([+-])(\d{2}):(\d{2})$/.exec(offset.trim()) : null;
  if (z) {
    const sign = z[1] === '-' ? -1 : 1;
    return Date.UTC(y, mo - 1, d, h, mi, s) - sign * (Number(z[2]) * 60 + Number(z[3])) * 60_000;
  }
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

/** Where the track was at a time, between the two fixes either side; null outside the track. */
export function placeAt(points: readonly { timestamp: number; latitude: number; longitude: number }[], t: number): [number, number] | null {
  if (!points.length || t < points[0]!.timestamp - 60_000 || t > points[points.length - 1]!.timestamp + 60_000) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.timestamp <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!;
  const b = points[hi]!;
  const f = b.timestamp > a.timestamp ? Math.max(0, Math.min(1, (t - a.timestamp) / (b.timestamp - a.timestamp))) : 0;
  return [a.latitude + (b.latitude - a.latitude) * f, a.longitude + (b.longitude - a.longitude) * f];
}
