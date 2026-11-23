/**
 * Spherical geometry. Everything here assumes a spherical Earth (R = 6371 km),
 * which is plenty accurate for the puzzles.
 */
export type LngLat = [number, number];

export const R_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
export const wrapLng = (l: number) => ((((l + 180) % 360) + 360) % 360) - 180;
export const norm360 = (b: number) => ((b % 360) + 360) % 360;

/** Great-circle distance in km. */
export function distanceKm(a: LngLat, b: LngLat): number {
  const [l1, p1] = [rad(a[0]), rad(a[1])];
  const [l2, p2] = [rad(b[0]), rad(b[1])];
  const h =
    Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle bearing from a to b (degrees clockwise from north). */
export function bearing(a: LngLat, b: LngLat): number {
  const [l1, p1] = [rad(a[0]), rad(a[1])];
  const [l2, p2] = [rad(b[0]), rad(b[1])];
  const y = Math.sin(l2 - l1) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1);
  return norm360(deg(Math.atan2(y, x)));
}

/** Point reached travelling `km` along a great circle from p at initial bearing `brg`. */
export function destination(p: LngLat, brg: number, km: number): LngLat {
  const d = km / R_KM;
  // From a pole every direction is south (or north), and the usual formula has nothing to turn against.
  if (Math.abs(p[1]) > 89.999) return p[1] > 0 ? [wrapLng(p[0] + 180 - brg), 90 - deg(d)] : [wrapLng(p[0] + brg), deg(d) - 90];
  const t = rad(brg);
  const [l1, p1] = [rad(p[0]), rad(p[1])];
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
  const l2 =
    l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [wrapLng(deg(l2)), deg(p2)];
}

/** Points along the great circle from a to b, inclusive. */
export function greatCircle(a: LngLat, b: LngLat, n = 128): LngLat[] {
  const km = distanceKm(a, b);
  const brg = bearing(a, b);
  const out: LngLat[] = [];
  for (let i = 0; i <= n; i++) out.push(destination(a, brg, (km * i) / n));
  return out;
}

/** Split a wrapped-longitude line where it crosses ±180°, interpolating the crossing. */
export function splitAntimeridian(line: LngLat[]): LngLat[][] {
  const parts: LngLat[][] = [];
  let cur: LngLat[] = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (i > 0) {
      const q = line[i - 1];
      const d = p[0] - q[0];
      if (Math.abs(d) > 180) {
        const edge = q[0] > 0 ? 180 : -180;
        const pAdj = p[0] + (q[0] > 0 ? 360 : -360);
        const f = (edge - q[0]) / (pAdj - q[0]);
        const lat = q[1] + (p[1] - q[1]) * f;
        cur.push([edge, lat]);
        parts.push(cur);
        cur = [[-edge, lat]];
      }
    }
    cur.push(p);
  }
  if (cur.length > 1) parts.push(cur);
  return parts;
}

// ---- the sun, for the day/night shading

export function sunPosition(date: Date): { lng: number; lat: number } {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = rad((357.528 + 0.9856003 * n) % 360);
  const lambda = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const eps = rad(23.439 - 0.0000004 * n);
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmstHours = (18.697374558 + 24.06570982441908 * n) % 24;
  return { lng: wrapLng(deg(ra) - gmstHours * 15), lat: deg(dec) };
}

/** Polygon of everywhere the sun sits below `altitudeDeg` (0 = night, −6/−12/−18 = twilights). */
export function darknessPolygon(date: Date, altitudeDeg = 0): LngLat[] {
  const sun = sunPosition(date);
  const flip = sun.lat < 0;
  const dec = rad(Math.max(Math.abs(sun.lat), 0.05));
  const sinH = Math.sin(rad(altitudeDeg));
  const ring: LngLat[] = [];
  for (let lng = -180; lng <= 180; lng += 2) {
    const H = rad(lng - sun.lng);
    const a = Math.sin(dec);
    const b = Math.cos(dec) * Math.cos(H);
    const f = (phi: number) => a * Math.sin(phi) + b * Math.cos(phi);
    let lo = -Math.PI / 2;
    let hi = Math.min(Math.PI / 2, Math.atan2(a, b));
    let lat: number;
    if (f(lo) >= sinH) lat = -90;
    else if (f(hi) < sinH) lat = deg(hi);
    else {
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (f(mid) < sinH) lo = mid;
        else hi = mid;
      }
      lat = deg((lo + hi) / 2);
    }
    ring.push([lng, flip ? -lat : lat]);
  }
  const pole = flip ? 90 : -90;
  ring.push([180, pole], [-180, pole], ring[0]);
  return ring;
}

// ---- formatting

export const fmtKm = (km: number) =>
  km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString('en-US')} km`;


/** Sun's altitude above the horizon (degrees) at a place and time. */
export function sunAltitude(date: Date, p: LngLat): number {
  const s = sunPosition(date);
  const H = rad(p[0] - s.lng);
  const phi = rad(p[1]);
  const dec = rad(s.lat);
  return deg(Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)));
}

/** Minute of the UTC day (starting at `day`) when the sun rises or sets at p. */
export function sunEventMinute(day: Date, p: LngLat, kind: 'rise' | 'set'): number {
  let prev = sunAltitude(day, p);
  for (let m = 1; m <= 1440; m++) {
    const alt = sunAltitude(new Date(day.getTime() + m * 60000), p);
    if (kind === 'set' ? prev >= 0 && alt < 0 : prev < 0 && alt >= 0) return m;
    prev = alt;
  }
  return -1;
}

/** Minute of the day as HH:MM. */
export const hhmm = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Where two polylines on the globe cross, treating each step as a short great-circle arc. */
export function crossings(a: LngLat[], b: LngLat[]): LngLat[] {
  type V = [number, number, number];
  const rad = Math.PI / 180;
  const vec = ([lng, lat]: LngLat): V => [Math.cos(lat * rad) * Math.cos(lng * rad), Math.cos(lat * rad) * Math.sin(lng * rad), Math.sin(lat * rad)];
  const cross = (u: V, v: V): V => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u: V, v: V) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const A = a.map(vec);
  const B = b.map(vec);
  const out: LngLat[] = [];
  const lenB = B.map((p, j) => (j + 1 < B.length ? Math.acos(Math.min(1, dot(p, B[j + 1]))) : 0));
  for (let i = 0; i + 1 < A.length; i++) {
    const n1 = cross(A[i], A[i + 1]);
    const la = dot(A[i], A[i + 1]);
    for (let j = 0; j + 1 < B.length; j++) {
      // Further apart than the two steps are long: they cannot meet.
      if (dot(A[i], B[j]) < Math.cos(Math.min(Math.PI, Math.acos(Math.min(1, la)) + lenB[j] + 0.01))) continue;
      const n2 = cross(B[j], B[j + 1]);
      let x = cross(n1, n2);
      const len = Math.hypot(x[0], x[1], x[2]);
      if (len < 1e-12) continue;
      x = [x[0] / len, x[1] / len, x[2] / len];
      if (dot(x, A[i]) < 0) x = [-x[0], -x[1], -x[2]];
      const lb = dot(B[j], B[j + 1]);
      // On both arcs: no further from either end than the arc is long.
      const eps = 1e-9;
      if (dot(x, A[i]) >= la - eps && dot(x, A[i + 1]) >= la - eps && dot(x, B[j]) >= lb - eps && dot(x, B[j + 1]) >= lb - eps) {
        out.push([Math.atan2(x[1], x[0]) / rad, Math.asin(Math.max(-1, Math.min(1, x[2]))) / rad]);
      }
    }
  }
  return out;
}
