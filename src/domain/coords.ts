// ============================================================
// A position written the ways a rescue team or a paper map reads it:
// latitude and longitude (decimal and degrees-minutes-seconds), UTM, and
// in Great Britain the Ordnance Survey grid reference. All worked out on
// the phone. The OS grid uses a Helmert transformation from WGS84 to
// OSGB36, good to about 5 m, which is the OS's own figure for it.
// ============================================================

const RAD = Math.PI / 180;

/** "57.12000° N, 3.66000° W" */
export function formatLatLon(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
}

/** "57° 07′ 12.0″ N, 3° 39′ 36.0″ W" */
export function formatDms(lat: number, lon: number): string {
  const part = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v);
    let d = Math.floor(a);
    let m = Math.floor((a - d) * 60);
    let s = Math.round(((a - d) * 60 - m) * 600) / 10;
    if (s >= 60) {
      s = 0;
      m += 1;
    }
    if (m >= 60) {
      m = 0;
      d += 1;
    }
    return `${d}° ${String(m).padStart(2, '0')}′ ${s.toFixed(1).padStart(4, '0')}″ ${v >= 0 ? pos : neg}`;
  };
  return `${part(lat, 'N', 'S')}, ${part(lon, 'E', 'W')}`;
}

interface Ellipsoid {
  a: number;
  b: number;
}
const WGS84: Ellipsoid = { a: 6378137, b: 6356752.314245 };
const AIRY1830: Ellipsoid = { a: 6377563.396, b: 6356256.909 };

/** Transverse Mercator: easting and northing from latitude and longitude, in degrees. */
function transverseMercator(lat: number, lon: number, e: Ellipsoid, f0: number, lat0: number, lon0: number, e0: number, n0: number): [number, number] {
  const { a, b } = e;
  const phi = lat * RAD;
  const lam = lon * RAD;
  const phi0 = lat0 * RAD;
  const lam0 = lon0 * RAD;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const tan = Math.tan(phi);
  const nu = (a * f0) / Math.sqrt(1 - e2 * sin * sin);
  const rho = (a * f0 * (1 - e2)) / Math.pow(1 - e2 * sin * sin, 1.5);
  const eta2 = nu / rho - 1;
  const dPhi = phi - phi0;
  const sPhi = phi + phi0;
  const ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * dPhi;
  const mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(dPhi) * Math.cos(sPhi);
  const mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * dPhi) * Math.cos(2 * sPhi);
  const md = (35 / 24) * n3 * Math.sin(3 * dPhi) * Math.cos(3 * sPhi);
  const m = b * f0 * (ma - mb + mc - md);
  const cos3 = cos * cos * cos;
  const cos5 = cos3 * cos * cos;
  const tan2 = tan * tan;
  const tan4 = tan2 * tan2;
  const i = m + n0;
  const ii = (nu / 2) * sin * cos;
  const iii = (nu / 24) * sin * cos3 * (5 - tan2 + 9 * eta2);
  const iiia = (nu / 720) * sin * cos5 * (61 - 58 * tan2 + tan4);
  const iv = nu * cos;
  const v = (nu / 6) * cos3 * (nu / rho - tan2);
  const vi = (nu / 120) * cos5 * (5 - 18 * tan2 + tan4 + 14 * eta2 - 58 * tan2 * eta2);
  const dl = lam - lam0;
  const dl2 = dl * dl;
  const north = i + ii * dl2 + iii * dl2 * dl2 + iiia * dl2 * dl2 * dl2;
  const east = e0 + iv * dl + v * dl2 * dl + vi * dl2 * dl2 * dl;
  return [east, north];
}

export interface Utm {
  zone: number;
  band: string;
  easting: number;
  northing: number;
}

/** UTM on WGS84, with the zone exceptions for Norway and Svalbard. */
export function toUtm(lat: number, lon: number): Utm | null {
  if (lat < -80 || lat > 84) return null;
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72) {
    if (lon >= 0 && lon < 9) zone = 31;
    else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35;
    else if (lon >= 33 && lon < 42) zone = 37;
  }
  const lon0 = (zone - 1) * 6 - 180 + 3;
  const [east, north] = transverseMercator(lat, lon, WGS84, 0.9996, 0, lon0, 500000, lat < 0 ? 10000000 : 0);
  const band = 'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((lat + 80) / 8)]!;
  return { zone, band, easting: Math.round(east), northing: Math.round(north) };
}

export function formatUtm(u: Utm): string {
  return `${u.zone}${u.band} ${u.easting} ${u.northing}`;
}

/** WGS84 to OSGB36 latitude and longitude, by the OS's seven-parameter Helmert transformation. */
function wgs84ToOsgb36(lat: number, lon: number): [number, number] {
  const toXyz = (phi: number, lam: number, e: Ellipsoid) => {
    const e2 = 1 - (e.b * e.b) / (e.a * e.a);
    const nu = e.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    return [nu * Math.cos(phi) * Math.cos(lam), nu * Math.cos(phi) * Math.sin(lam), nu * (1 - e2) * Math.sin(phi)] as const;
  };
  const [x, y, z] = toXyz(lat * RAD, lon * RAD, WGS84);
  const tx = -446.448;
  const ty = 125.157;
  const tz = -542.06;
  const s = 20.4894e-6;
  const rx = (-0.1502 / 3600) * RAD;
  const ry = (-0.247 / 3600) * RAD;
  const rz = (-0.8421 / 3600) * RAD;
  const x2 = tx + (1 + s) * x - rz * y + ry * z;
  const y2 = ty + rz * x + (1 + s) * y - rx * z;
  const z2 = tz - ry * x + rx * y + (1 + s) * z;
  const { a, b } = AIRY1830;
  const e2 = 1 - (b * b) / (a * a);
  const p = Math.hypot(x2, y2);
  let phi = Math.atan2(z2, p * (1 - e2));
  for (let i = 0; i < 10; i++) {
    const nu = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    phi = Math.atan2(z2 + e2 * nu * Math.sin(phi), p);
  }
  return [phi / RAD, Math.atan2(y2, x2) / RAD];
}

/**
 * The Ordnance Survey grid reference, to 10 figures (1 m): "NN 16661 71250".
 * Null outside Great Britain's grid.
 */
export function toOsGrid(lat: number, lon: number): string | null {
  if (lat < 49.8 || lat > 61 || lon < -8.7 || lon > 2.1) return null;
  const [la, lo] = wgs84ToOsgb36(lat, lon);
  const [e, n] = transverseMercator(la, lo, AIRY1830, 0.9996012717, 49, -2, 400000, -100000);
  if (e < 0 || e >= 700000 || n < 0 || n >= 1300000) return null;
  const e100k = Math.floor(e / 100000);
  const n100k = Math.floor(n / 100000);
  let l1 = 19 - n100k - ((19 - n100k) % 5) + Math.floor((e100k + 10) / 5);
  let l2 = (((19 - n100k) * 5) % 25) + (e100k % 5);
  // The grid letters skip I.
  if (l1 > 7) l1++;
  if (l2 > 7) l2++;
  const letters = String.fromCharCode(l1 + 65, l2 + 65);
  const pad = (v: number) => String(Math.floor(v % 100000)).padStart(5, '0');
  return `${letters} ${pad(e)} ${pad(n)}`;
}

/** Every way of writing a position, for the location sheet and the text sent in an emergency. */
export function positionText(lat: number, lon: number): { latLon: string; dms: string; utm: string | null; osGrid: string | null } {
  const utm = toUtm(lat, lon);
  return { latLon: formatLatLon(lat, lon), dms: formatDms(lat, lon), utm: utm ? formatUtm(utm) : null, osGrid: toOsGrid(lat, lon) };
}
