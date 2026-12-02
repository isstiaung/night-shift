import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { destination, distanceKm, greatCircle, type LngLat } from './geo';

/**
 * The rest of the night, going on around you: aircraft crawling along real routes, ships on the
 * sea lanes, and cloud drifting with the winds. Background only: faint, small, and drawn under
 * everything the player puts on the chart. Time runs fast here, or nothing would be seen to move.
 */

const AIR: Record<string, LngLat> = {
  LHR: [-0.45, 51.47], CDG: [2.55, 49.01], FRA: [8.57, 50.03], MAD: [-3.57, 40.47], KEF: [-22.6, 63.98],
  JFK: [-73.78, 40.64], ORD: [-87.9, 41.98], YYZ: [-79.63, 43.68], LAX: [-118.41, 33.94], SFO: [-122.38, 37.62],
  GRU: [-46.47, -23.43], SCL: [-70.79, -33.39], JNB: [28.24, -26.13], NBO: [36.93, -1.32], CAI: [31.41, 30.11],
  DXB: [55.36, 25.25], DOH: [51.6, 25.27], DEL: [77.1, 28.56], BOM: [72.87, 19.09], BLR: [77.7, 13.2],
  MAA: [80.17, 12.99], COK: [76.4, 10.15], SIN: [103.99, 1.36], BKK: [100.75, 13.69], HKG: [113.92, 22.31],
  HND: [139.78, 35.55], SYD: [151.18, -33.94], AKL: [174.79, -37.0], ANC: [-149.99, 61.17], HNL: [-157.92, 21.32],
};
const FLIGHTS = [
  'LHR JFK', 'CDG JFK', 'FRA ORD', 'LHR YYZ', 'KEF JFK', 'MAD GRU', 'MAD SCL', 'LHR DXB', 'CDG DOH', 'DXB SIN',
  'DEL LHR', 'BOM DXB', 'COK DXB', 'BLR SIN', 'MAA SIN', 'SIN SYD', 'BKK SYD', 'HND SFO', 'HND ANC', 'LAX SYD',
  'LAX HNL', 'HNL AKL', 'SFO JFK', 'DXB JNB', 'DOH NBO', 'CAI JNB', 'GRU JNB', 'HKG SIN', 'DEL BKK', 'FRA DEL',
];
/** The sea lanes, as waypoints that keep to open water. */
const LANES: LngLat[][] = [
  [[32.4, 29.8], [34.6, 26.6], [38.6, 20.6], [43.4, 12.6], [51.5, 12.2], [65, 9.5], [80.4, 5.6], [91, 5.8], [97.6, 5.2], [103.6, 1.2]],
  [[103.9, 1.4], [107.5, 6.5], [111.5, 13.5], [114.3, 21.9]],
  [[-5.7, 35.9], [-20, 37], [-45, 39.5], [-73.8, 40.2]],
  [[-5.2, 48.6], [-25, 50], [-52.5, 46.6]],
  [[-5.7, 35.9], [-12, 28], [-18.6, 14.5], [-12.5, 3], [5, -20], [17.6, -34.6], [30, -36.5], [57.5, -22], [72.5, 5.5], [72.8, 18.6]],
  [[-79.6, 8.8], [-87, 10.5], [-104.5, 18.5], [-118.2, 33.6]],
  [[121.5, 30.8], [140, 33], [-160, 40], [-124.5, 37.8]],
  [[55.3, 25.4], [57.6, 22.8], [64, 22.4], [72.8, 18.8]],
  [[72.8, 18.8], [75.2, 12.2], [76.2, 9.6]],
];

interface Path {
  pts: LngLat[];
  /** Kilometres from the start at each point. */
  at: number[];
  km: number;
}
function path(waypoints: LngLat[]): Path {
  const pts = waypoints.slice(0, 1);
  for (let i = 1; i < waypoints.length; i++) {
    const leg = greatCircle(waypoints[i - 1], waypoints[i], Math.max(4, Math.round(distanceKm(waypoints[i - 1], waypoints[i]) / 120)));
    pts.push(...leg.slice(1));
  }
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + distanceKm(pts[i - 1], pts[i]));
  return { pts, at, km: at[at.length - 1] };
}
/** The point `s` kilometres along. */
function along(p: Path, s: number): LngLat {
  let lo = 0;
  let hi = p.at.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.at[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = p.pts[lo];
  const b = p.pts[hi];
  const t = Math.min(1, Math.max(0, (s - p.at[lo]) / Math.max(1e-6, p.at[hi] - p.at[lo])));
  let dl = b[0] - a[0];
  if (dl > 180) dl -= 360;
  if (dl < -180) dl += 360;
  return [a[0] + dl * t, a[1] + (b[1] - a[1]) * t];
}

interface Mover {
  p: Path;
  /** Kilometres a second, on screen. */
  v: number;
  /** Where along the path it was at time zero. */
  s0: number;
  ship: boolean;
  /** Each aircraft's strobe keeps its own time. */
  blink: number;
}

/** Seeded, so the sky is the same from one visit to the next. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

interface Puff {
  at: LngLat;
  /** Its size at zoom 0, in pixels. */
  r: number;
  o: number;
  /** Degrees of longitude a second: east in the westerlies, west in the trade winds. */
  drift: number;
}

/** On a phone, a chapter's story or desk panel covers the whole map: nothing out there needs moving. */
const covered = () => {
  const b = document.body.dataset;
  return innerWidth < 900 && (b.phase === 'play' || b.phase === 'result') && b.m !== 'map';
};

export class NightLife {
  private movers: Mover[] = [];
  private puffs: Puff[] = [];
  private frame = 0;
  private last = 0;
  private lastCloud = 0;
  private t0 = performance.now();
  private map: MLMap;

  constructor(map: MLMap, still: boolean) {
    this.map = map;
    const r = rng(7);
    for (const f of FLIGHTS) {
      const [a, b] = f.split(' ').map((c) => AIR[c]);
      for (const [from, to] of [[a, b], [b, a]]) {
        const p = path([from, to]);
        // One or two in the air each way, spread along the route.
        const n = p.km > 7000 ? 2 : 1;
        for (let i = 0; i < n; i++) this.movers.push({ p, v: 22 + r() * 8, s0: r() * p.km, ship: false, blink: r() * 3000 });
      }
    }
    for (const lane of LANES) {
      for (const w of [lane, [...lane].reverse()]) {
        const p = path(w);
        const n = Math.max(1, Math.round(p.km / 4000));
        for (let i = 0; i < n; i++) this.movers.push({ p, v: 3 + r() * 1.5, s0: ((i + r() * 0.6) / n) * p.km, ship: true, blink: 0 });
      }
    }
    // Cloud where cloud lives: along the Equator, and in the stormy belts of both hemispheres.
    const bands: [number, number, number][] = [
      [-2, 10, -0.05],
      [38, 62, 0.09],
      [-60, -40, 0.1],
      [18, 32, -0.035],
    ];
    for (let i = 0; i < 46; i++) {
      const [s, n, drift] = bands[i % bands.length];
      const at: LngLat = [-180 + r() * 360, s + r() * (n - s)];
      const size = 2 + r() * 2.5;
      // A cloud is a few soft puffs huddled together.
      const k = 3 + Math.floor(r() * 4);
      for (let j = 0; j < k; j++) {
        this.puffs.push({ at: destination(at, r() * 360, r() * 420), r: size * (0.55 + r() * 0.6), o: 0.035 + r() * 0.045, drift: drift * (0.8 + r() * 0.4) });
      }
    }
    this.draw(performance.now(), true);
    if (still) return;
    const step = (now: number) => {
      this.frame = requestAnimationFrame(step);
      // Eight frames a second is plenty for something this slow and this faint, and cloud needs far fewer.
      if (now - this.last < 125 || covered()) return;
      this.last = now;
      this.draw(now, now - this.lastCloud > 400);
    };
    this.frame = requestAnimationFrame(step);
  }

  private set(id: string, data: GeoJSON.GeoJSON) {
    (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }

  private draw(now: number, clouds: boolean) {
    const t = (now - this.t0) / 1000;
    const dots: GeoJSON.Feature[] = [];
    const trails: GeoJSON.Feature[] = [];
    for (const m of this.movers) {
      const s = (((m.s0 + m.v * t) % m.p.km) + m.p.km) % m.p.km;
      // Taking off and landing: fade in and out over the first and last stretch.
      const edge = Math.min(1, s / 300, (m.p.km - s) / 300);
      const at = along(m.p, s);
      // An aircraft's strobe: a short bright blink every couple of seconds.
      const strobe = !m.ship && (now + m.blink) % 2400 < 140 ? 1 : 0;
      dots.push({ type: 'Feature', properties: { o: edge * (m.ship ? 0.6 : 0.65 + strobe * 0.35), ship: m.ship ? 1 : 0 }, geometry: { type: 'Point', coordinates: at } });
      if (!m.ship && s > 60) {
        const tail: LngLat[] = [];
        for (let k = 6; k >= 0; k--) {
          const q = along(m.p, Math.max(0, s - k * 45));
          // Keep the tail in one piece across ±180: each point no more than half the world from the last.
          const last = tail[tail.length - 1];
          if (last) q[0] = last[0] + ((((q[0] - last[0]) % 360) + 540) % 360) - 180;
          tail.push(q);
        }
        trails.push({ type: 'Feature', properties: { o: edge }, geometry: { type: 'LineString', coordinates: tail } });
      }
    }
    this.set('traffic', { type: 'FeatureCollection', features: dots });
    this.set('contrails', { type: 'FeatureCollection', features: trails });
    if (!clouds) return;
    this.lastCloud = now;
    this.set('clouds', {
      type: 'FeatureCollection',
      features: this.puffs.map((p) => ({
        type: 'Feature',
        properties: { r: p.r, o: p.o },
        geometry: { type: 'Point', coordinates: [((p.at[0] + p.drift * t + 540) % 360) - 180, p.at[1]] },
      })),
    });
  }

  stop() {
    cancelAnimationFrame(this.frame);
  }
}
