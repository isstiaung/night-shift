/**
 * Open water: a live shift. The globe runs on its own clock: ships work the lanes,
 * storms bloom and drift, the night line sweeps round. A ship that sails into a storm
 * goes quiet. You find it by swinging a station's antenna until the voice comes out
 * of the static, lock bearings from two stations, and send a search plane to where
 * they cross, before the ship's battery dies. It keeps drifting while you work.
 */
import type { GeoJSONSource } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import { bearing, destination, distanceKm, fmtKm, greatCircle, hhmm, splitAntimeridian, sunAltitude, type LngLat } from './geo';
import { isLand } from './land.gen';
import { PLOT_COLORS, type StoryMap } from './map';
import * as sound from './sound';
import { STATIONS, WATCH_TROUBLE, type Place } from './story';
import { CHATTER, NEAR } from './voiceparts';

// ---- how the world runs. Distances are real; speeds are not, so that six minutes holds a day.
const GAME_MIN_PER_SEC = 4;
const SHIP_KMH = 140;
const PLANE_KMH = 900;
const DRIFT_KMH = 30;
const PLANE_RANGE_KM = 6500;
const SEARCH_KM = 220;
/** How far off a caller can hear a plane's engine, and so knows to fire a flare. */
const EAR_KM = 450;
/** Seconds a flare burns: the time you have to tap it. */
const FLARE_S = 7;
/** How far the storm carries a ship from where it was last seen. More than EAR_KM, so the ring is not worth searching. */
const ADRIFT_KM = [520, 950];
const HEAR_KM = 6000;
const BEAM_KM = 7000;
const LOBE_DEG = 8;
const BATTERY_S = 140;
const LOCK_FADES_S = 70;
/** A plane inside a storm flies at this fraction of its speed, and cannot be reached by radio. */
const STORM_DRAG = 0.6;
/** When each ship goes quiet, in seconds into the shift. */
const CALLS_AT = [10, 62, 108, 150, 190, 228, 262];
/** A veteran's shift has two more callers, in the gaps. */
const MORE_CALLS_AT = [84, 170];
/** Stations north of this hear nothing while a solar flare is on. */
const FLARE_LAT = 35;
const FLARE_FROM = 70;
const FLARE_TO = 210;

/** Not every night is the same night. The first four shifts meet each kind once. */
const NIGHTS = [
  { id: 'calm', name: 'An ordinary night', blurb: 'Storms come and go. Ships go quiet one at a time.' },
  { id: 'hurricane', name: 'Hurricane night', blurb: 'One enormous storm, and every ship near it is in trouble.' },
  { id: 'convoy', name: 'Convoy night', blurb: 'Four ships are sailing together. If they go quiet, they go together.' },
  { id: 'flare', name: 'Solar flare', blurb: 'The sun is restless. The northern stations will go deaf for a while.' },
] as const;
/** Where a hurricane sits, and the lanes (by index) that run under it. */
const BASINS: { c: LngLat; lanes: number[] }[] = [
  { c: [-42, 36], lanes: [0, 1, 2] },
  { c: [96, -26], lanes: [7, 8, 11] },
];
/** Lanes long and open enough for a convoy. */
const CONVOY_LANES = [1, 7, 8, 12, 17];
const SHIFT_S = 330;
const STORM_WARNING_S = 16;

const port = (name: string, lng: number, lat: number): [string, LngLat] => [name, [lng, lat]];
const P = Object.fromEntries([
  port('stj', -52.71, 47.56), port('lis', -9.14, 38.72), port('hal', -63.57, 44.65), port('dkr', -17.47, 14.72),
  port('mia', -80.19, 25.76), port('rec', -34.88, -8.05), port('cpt', 18.42, -33.92), port('per', 115.74, -32.05),
  port('cmb', 79.86, 6.93), port('bom', 72.88, 19.08), port('mba', 39.67, -4.05), port('cok', 76.27, 9.93),
  port('tyo', 139.8, 35.4), port('hnl', -157.86, 21.31), port('ppt', -149.57, -17.54), port('anc', -150.0, 59.5),
  port('akl', 174.76, -36.85), port('hob', 147.33, -42.88), port('lim', -77.14, -12.05), port('ush', -68.3, -54.8),
]);
/** Lanes whose great circles stay over water. */
const LANES: [string, string][] = [
  ['stj', 'lis'], ['hal', 'dkr'], ['mia', 'lis'], ['rec', 'dkr'], ['rec', 'cpt'], ['dkr', 'cpt'], ['ush', 'cpt'],
  ['cpt', 'per'], ['cmb', 'per'], ['bom', 'mba'], ['cok', 'mba'], ['hob', 'per'],
  ['tyo', 'hnl'], ['hnl', 'ppt'], ['hnl', 'anc'], ['ppt', 'akl'], ['akl', 'hob'], ['lim', 'ppt'], ['hnl', 'lim'], ['akl', 'hnl'],
];
const NAMES = ['Pelican', 'Konkan', 'Nilgiri', 'Heron', 'Tern', 'Chilika', 'Jasmine', 'Reef', 'Pearl', 'Dolphin', 'Seagull', 'Monsoon', 'Lagoon', 'Tamarind', 'Vanilla', 'Mango', 'Pepper', 'Cardamom', 'Clove', 'Ginger'];
/** Names for ships that replace ones that were lost, and for extra ships on busy nights. */
const MORE_NAMES = ['Hibiscus', 'Banyan', 'Neem', 'Teak', 'Sandal', 'Mulberry', 'Palmyra', 'Cashew', 'Nutmeg', 'Turmeric', 'Cinnamon', 'Fennel', 'Anchor', 'Lantern', 'Compass', 'Driftwood'];
const AIRFIELDS = STATIONS.filter((s) => s.id !== 'cmb');
const GEOMAGNETIC_POLES: LngLat[] = [[-72.7, 80.7], [107.3, -80.7]];
/** Big cities, for lights on the night side. */
const CITIES: LngLat[] = [
  [-74, 40.7], [-118.2, 34.1], [-87.6, 41.9], [-95.4, 29.8], [-79.4, 43.7], [-99.1, 19.4], [-80.2, 25.8], [-122.4, 37.8], [-123.1, 49.3], [-77, 38.9],
  [-46.6, -23.5], [-43.2, -22.9], [-58.4, -34.6], [-77, -12], [-74.1, 4.7], [-70.7, -33.4], [-66.9, 10.5], [-38.5, -12.9], [-82.4, 23.1],
  [-0.1, 51.5], [2.35, 48.9], [13.4, 52.5], [-3.7, 40.4], [12.5, 41.9], [37.6, 55.8], [28.98, 41], [23.7, 38], [4.9, 52.4], [18.1, 59.3], [30.5, 50.5], [-9.1, 38.7], [16.4, 48.2], [21, 52.2],
  [31.2, 30], [3.4, 6.5], [28, -26.2], [36.8, -1.3], [18.4, -33.9], [-7.6, 33.6], [38.7, 9], [32.6, 15.6], [13.2, -8.8], [39.3, -6.8], [-17.5, 14.7], [-0.2, 5.6],
  [72.9, 19.1], [77.2, 28.6], [88.4, 22.6], [80.3, 13.1], [77.6, 13], [78.5, 17.4], [67, 24.9], [74.3, 31.5], [90.4, 23.8], [79.9, 6.9], [85.3, 27.7],
  [51.4, 35.7], [44.4, 33.3], [46.7, 24.7], [55.3, 25.3], [69.2, 41.3], [76.9, 43.2],
  [116.4, 39.9], [121.5, 31.2], [113.3, 23.1], [114.2, 22.3], [104.1, 30.7], [139.7, 35.7], [135.5, 34.7], [127, 37.6], [121.5, 25], [120.98, 14.6], [106.8, -6.2], [103.8, 1.35], [100.5, 13.75], [106.7, 10.8], [101.7, 3.1], [96.2, 16.8],
  [151.2, -33.9], [144.96, -37.8], [115.9, -31.95], [153, -27.5], [174.8, -36.85], [-157.9, 21.3], [-149.9, 61.2],
];

interface Ship {
  name: string;
  /** Index into LANES for the ship that belongs to a lane; -1 for extras on a busy night. */
  lane: number;
  convoy?: boolean;
  /** When a doomed ship goes quiet, in seconds into the shift. */
  dueAt?: number;
  from: LngLat;
  course: number;
  len: number;
  km: number;
  dir: 1 | -1;
  pos: LngLat;
  state: 'ok' | 'quiet' | 'saved' | 'gone';
  // Once quiet:
  lastKnown?: LngLat;
  quietAt?: number;
  battery?: number;
  /** What the battery started at. */
  full?: number;
  drift?: number;
  color?: string;
  loop?: sound.Loop | null;
  voice?: string;
  trouble?: string;
  /** They have heard a plane, and said so. */
  heard?: boolean;
  /** What this ship says when nothing is wrong. */
  chat?: sound.Loop | null;
  /** The storm this ship is sailing into. */
  doomed?: Storm;
}
interface Storm { c: LngLat; r: number; full: number; hdg: number; age: number; life: number; kmh: number }
interface Plane { home: Place; pos: LngLat; target: LngLat; state: 'idle' | 'out' | 'circling' | 'back'; flown: number; dark?: boolean }
/** Fired by a caller who can hear a plane that has not found them. Tap it and the plane turns in. */
interface Flare { ship: Ship; plane: Plane; life: number; marker: maplibregl.Marker }
interface Lock { from: LngLat; deg: number; age: number; color: string }

/** What carries over from one shift to the next. Kept in the save file. */
export interface LiveMemory {
  best: number;
  shifts: number;
  /** Lane index to the name of the ship now working it, where the first ship was lost. */
  fleet: Record<number, string>;
  /** Ships you found, who say good evening. */
  friends: string[];
  /** Ships nobody reached, and where they were. */
  lost: { name: string; at: LngLat }[];
  /** Has been walked through a first rescue. */
  trained?: boolean;
}
export const freshMemory = (): LiveMemory => ({ best: 0, shifts: 0, fleet: {}, friends: [], lost: [] });

export interface LiveHost {
  view: StoryMap;
  /** 1 is standard; more is more forgiving. */
  leniency: number;
  /** How many callers in a shift: five for an apprentice, seven as standard, nine for a veteran. */
  calls?: number;
  /**
   * A walkthrough instead of a shift: one ship, a coach that waits for each step, no battery running
   * down, no drifting, no clock. Nothing in it is remembered except that it was done.
   */
  training?: boolean;
  memory: LiveMemory;
  /** Write the memory to disk: something worth remembering just happened. */
  remember(): void;
  exit(): void;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const angle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const point = (p: LngLat, props: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: p } });
const line = (pts: LngLat[], props: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'MultiLineString', coordinates: splitAntimeridian(pts) },
});
const ray = (from: LngLat, deg: number) => {
  const pts: LngLat[] = [];
  for (let km = 0; km <= BEAM_KM; km += 100) pts.push(destination(from, deg, km));
  return pts;
};
/** A circle on the ground. Longitudes are kept continuous so it can straddle the date line. */
function disc(c: LngLat, km: number, props: Record<string, unknown> = {}): GeoJSON.Feature {
  const ring: LngLat[] = [];
  for (let b = 0; b <= 360; b += 10) {
    const [lng, lat] = destination(c, b, km);
    ring.push([lng + (lng - c[0] > 180 ? -360 : lng - c[0] < -180 ? 360 : 0), lat]);
  }
  return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [ring] } };
}

const SOURCES = ['lv-cities', 'lv-aurora', 'lv-lanes', 'lv-wakes', 'lv-storms', 'lv-flash', 'lv-lost', 'lv-locks', 'lv-beam', 'lv-routes', 'lv-ghosts', 'lv-ships', 'lv-planes'];
function install(view: StoryMap) {
  const m = view.map;
  if (m.getSource('lv-ships')) return;
  for (const id of SOURCES) m.addSource(id, { type: 'geojson', data: fc([]) });
  m.addLayer({
    id: 'lv-cities', type: 'circle', source: 'lv-cities',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.4, 4, 3], 'circle-color': '#ffd58a', 'circle-opacity': 0.8, 'circle-blur': 0.5 },
  });
  m.addLayer({ id: 'lv-aurora-glow', type: 'line', source: 'lv-aurora', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 22, 4, 70], 'line-blur': ['interpolate', ['linear'], ['zoom'], 1, 16, 4, 50], 'line-opacity': ['get', 'glow'] } });
  m.addLayer({ id: 'lv-aurora', type: 'line', source: 'lv-aurora', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-blur': 5, 'line-opacity': ['get', 'core'] } });
  m.addLayer({ id: 'lv-lanes', type: 'line', source: 'lv-lanes', paint: { 'line-color': '#8fd3ff', 'line-width': 1, 'line-opacity': 0.13, 'line-dasharray': [2, 3] } });
  m.addLayer({ id: 'lv-wakes', type: 'line', source: 'lv-wakes', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#dfe6f5', 'line-width': 1.6, 'line-opacity': 0.3, 'line-blur': 1 } });
  // A storm is drawn as nested discs, so it is thickest at the heart.
  m.addLayer({ id: 'lv-storms', type: 'fill', source: 'lv-storms', paint: { 'fill-color': '#b9a6ff', 'fill-opacity': 0.13 } });
  m.addLayer({ id: 'lv-storms-edge', type: 'line', source: 'lv-storms', filter: ['==', ['get', 'edge'], true], paint: { 'line-color': '#d9ceff', 'line-width': 1.5, 'line-opacity': 0.5, 'line-blur': 2 } });
  m.addLayer({ id: 'lv-flash', type: 'circle', source: 'lv-flash', paint: { 'circle-radius': ['get', 'r'], 'circle-color': '#f4f0ff', 'circle-blur': 1, 'circle-opacity': ['get', 'o'] } });
  m.addLayer({ id: 'lv-lost', type: 'circle', source: 'lv-lost', paint: { 'circle-radius': 3, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ff8f93', 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.6 } });
  m.addLayer({
    id: 'lv-lost-names', type: 'symbol', source: 'lv-lost', minzoom: 2,
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-offset': [0, 1.1] },
    paint: { 'text-color': '#b98a8c', 'text-halo-color': '#05070f', 'text-halo-width': 1.5 },
  });
  m.addLayer({ id: 'lv-locks', type: 'line', source: 'lv-locks', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': ['get', 'fade'] } });
  m.addLayer({ id: 'lv-beam', type: 'line', source: 'lv-beam', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#fff3c4', 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'], 'line-blur': 1 } });
  m.addLayer({ id: 'lv-routes', type: 'line', source: 'lv-routes', paint: { 'line-color': '#5ee6d0', 'line-width': 1.4, 'line-opacity': 0.6, 'line-dasharray': [1, 2] } });
  m.addLayer({ id: 'lv-ghosts', type: 'circle', source: 'lv-ghosts', paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.9 } });
  m.addLayer({
    id: 'lv-ghost-names', type: 'symbol', source: 'lv-ghosts',
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.6], 'text-allow-overlap': true },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#05070f', 'text-halo-width': 2 },
  });
  m.addLayer({ id: 'lv-ships', type: 'circle', source: 'lv-ships', paint: { 'circle-radius': 3.2, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#05070f', 'circle-stroke-width': 1 } });
  m.addLayer({
    id: 'lv-ship-names', type: 'symbol', source: 'lv-ships', minzoom: 2.2,
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1.1] },
    paint: { 'text-color': '#9aa3b8', 'text-halo-color': '#05070f', 'text-halo-width': 1.5 },
  });
  m.addLayer({ id: 'lv-planes', type: 'circle', source: 'lv-planes', paint: { 'circle-radius': 5, 'circle-color': '#5ee6d0', 'circle-opacity': ['get', 'o'], 'circle-stroke-color': '#eafffb', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': ['get', 'o'] } });
}

export function startLive(host: LiveHost): void {
  const { view } = host;
  const set = (id: string, features: GeoJSON.Feature[]) => (view.map.getSource(id) as GeoJSONSource | undefined)?.setData(fc(features));
  const day = Date.UTC(2026, 10, 18, 17, 0);

  // ---------------------------------------------------------------- the world
  const mem = host.memory;
  const along = (s: Ship, km: number) => destination(s.from, s.course, km);
  // In development, ?night=flare (or hurricane, convoy, calm) picks the night, for testing.
  const asked = import.meta.env.DEV ? NIGHTS.find((n) => n.id === new URLSearchParams(location.search).get('night')) : undefined;
  const training = !!host.training;
  /** How forgiving the search is: the walkthrough is as gentle as it gets. */
  const ease = training ? 1.75 : host.leniency;
  const night = training ? NIGHTS[0] : (asked ?? NIGHTS[mem.shifts < NIGHTS.length ? mem.shifts : Math.floor(Math.random() * NIGHTS.length)]);
  const ship = (lane: number, name: string, at = 0.12 + 0.76 * Math.random(), dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1): Ship => {
    const from = P[LANES[lane][0]];
    const len = distanceKm(from, P[LANES[lane][1]]);
    const course = bearing(from, P[LANES[lane][1]]);
    return { name, lane, from, course, len, km: len * at, dir, pos: destination(from, course, len * at), state: 'ok' };
  };
  const ships: Ship[] = LANES.map((_, i) => ship(i, mem.fleet[i] ?? NAMES[i]));
  /** A name no ship has, for a newcomer. */
  const spare = () => {
    const used = new Set([...ships.map((s) => s.name), ...Object.values(mem.fleet), ...mem.lost.map((l) => l.name)]);
    return [...MORE_NAMES, ...NAMES].find((n) => !used.has(n)) ?? `${NAMES[Math.floor(Math.random() * NAMES.length)]} II`;
  };
  const storms: Storm[] = [];
  let hurricane: Storm | null = null;
  if (night.id === 'hurricane') {
    const basin = BASINS[Math.floor(Math.random() * BASINS.length)];
    hurricane = { c: basin.c, r: 0, full: 1500, hdg: Math.random() * 360, age: 0, life: 1e6, kmh: 18 };
    storms.push(hurricane);
    // A busy basin: a second ship on each lane under the storm.
    for (const lane of basin.lanes) {
      // Both ships start near where their lane passes closest to the storm.
      const first = ships[lane];
      let closest = 0.5;
      for (let f = 0.1; f <= 0.9; f += 0.04) if (distanceKm(along(first, first.len * f), basin.c) < distanceKm(along(first, first.len * closest), basin.c)) closest = f;
      first.km = first.len * Math.max(0.08, closest - 350 / first.len);
      first.pos = along(first, first.km);
      const extra = ship(lane, spare(), Math.min(0.92, closest + 350 / first.len));
      extra.lane = -1;
      ships.push(extra);
    }
  }
  if (night.id === 'convoy') {
    const lane = CONVOY_LANES[Math.floor(Math.random() * CONVOY_LANES.length)];
    const lead = ships[lane];
    lead.km = lead.len * 0.3;
    lead.dir = 1;
    lead.convoy = true;
    for (let i = 1; i < 4; i++) {
      const next = ship(lane, spare(), 0.3 - (i * 170) / lead.len, 1);
      next.lane = -1;
      next.convoy = true;
      ships.push(next);
    }
  }
  /** When trouble starts, and whether it is the convoy's turn. */
  const schedule: { at: number; convoy?: boolean }[] =
    training ? [{ at: STORM_WARNING_S + 4 }] : night.id === 'convoy' ? [{ at: 10 }, { at: 62, convoy: true }, { at: 205 }, { at: 265 }] : (host.calls && host.calls > CALLS_AT.length ? [...CALLS_AT, ...MORE_CALLS_AT].sort((a, b) => a - b) : CALLS_AT.slice(0, host.calls ?? CALLS_AT.length)).map((at) => ({ at }));
  let flare = false;
  const deaf = (s: Place) => flare && s.at[1] > FLARE_LAT;
  const flashes: { p: LngLat; life: number; r: number }[] = [];
  const greeters = ships.filter((s) => mem.friends.includes(s.name)).slice(0, 2);
  const planes: Plane[] = AIRFIELDS.map((home) => ({ home, pos: home.at, target: home.at, state: 'idle', flown: 0 }));
  let locks: Lock[] = [];
  const flares: Flare[] = [];
  let t = 0; // seconds into the shift
  let nextCall = 0;
  let saved = 0;
  let lost = 0;
  let calls = 0;
  let over = false;
  let station: Place | null = null;
  let deg = 0;
  let mark: LngLat | null = null;
  let strength = 0;
  let hearing: Ship | null = null;
  /** The loudest ordinary traffic on the beam, and the crackle of storms. */
  let traffic = 0;
  let chatting: Ship | null = null;
  let crackling = 0;
  const inStorm = (p: LngLat) => storms.some((st) => st.r > 60 && distanceKm(st.c, p) < st.r);
  /** A station with a storm overhead hears nothing but lightning. */
  const stormed = (s: Place) => inStorm(s.at);
  const chatter = (s: Ship, i: number) => {
    const [voice, text] = CHATTER[i % CHATTER.length];
    s.chat = sound.voiceLoop(voice, text, 3 + Math.random() * 5);
  };
  const feed: string[] = [];
  const say = (text: string) => {
    feed.unshift(text);
    feed.length = Math.min(feed.length, 4);
  };
  const quiet = () => ships.filter((s) => s.state === 'quiet');
  const clock = () => hhmm(Math.floor(((day / 60000) % 1440) + t * GAME_MIN_PER_SEC) % 1440);

  /** Can two stations take usefully different bearings on this spot? */
  const fixable = (p: LngLat) => {
    // On a flare night, only count stations that will still be able to hear.
    const near = STATIONS.filter((s) => distanceKm(s.at, p) < HEAR_KM * 0.8 && (night.id !== 'flare' || s.at[1] <= FLARE_LAT));
    return near.some((a) => near.some((b) => a !== b && Math.min(angle(bearing(p, a.at), bearing(p, b.at)), 180 - angle(bearing(p, a.at), bearing(p, b.at))) > 30));
  };

  /** A storm blooms on a ship's course a little before that ship is due to go quiet. */
  function brew() {
    const ahead = (STORM_WARNING_S * GAME_MIN_PER_SEC * SHIP_KMH) / 60;
    const ok = ships.filter((s) => s.state === 'ok' && !s.doomed && !s.convoy);
    if (hurricane) {
      // The hurricane takes whoever is deepest inside it.
      const h = hurricane;
      const inside = ok.filter((s) => reachable(s.pos, 1000)).map((s) => ({ s, km: distanceKm(s.pos, h.c) })).filter((x) => x.km < h.full * 1.1).sort((a, b) => a.km - b.km)[0];
      if (inside) {
        inside.s.doomed = h;
        inside.s.dueAt = t + STORM_WARNING_S;
        return;
      }
    }
    const pool = ok.filter((s) => {
      const km = s.km + s.dir * ahead;
      return km > 200 && km < s.len - 200 && fixable(along(s, km)) && reachable(along(s, km), 1000);
    });
    // Never a ship that no plane could get to, even if that means one that is awkward to fix.
    const safe = ok.filter((s) => reachable(s.pos, 1100));
    const from = pool.length ? pool : safe.length ? safe : ok;
    const ship = from[Math.floor(Math.random() * from.length)] as Ship | undefined;
    if (!ship) return;
    const c = along(ship, Math.max(0, Math.min(ship.len, ship.km + ship.dir * ahead)));
    // The ship is somewhere under the storm, not at its eye: the storm alone does not give the position away.
    const full = 620 + Math.random() * 280;
    ship.doomed = { c: destination(c, Math.random() * 360, 470 + Math.random() * (full * 0.8 - 470)), r: 0, full, hdg: Math.random() * 360, age: 0, life: 150, kmh: 45 };
    ship.dueAt = t + STORM_WARNING_S;
    storms.push(ship.doomed);
  }
  /** One storm over the whole convoy; they drop off the air within seconds of each other. */
  function brewConvoy() {
    const group = ships.filter((s) => s.convoy && s.state === 'ok');
    if (!group.length) return brew();
    const ahead = (STORM_WARNING_S * GAME_MIN_PER_SEC * SHIP_KMH) / 60;
    const mid = group[Math.floor(group.length / 2)];
    const storm: Storm = { c: destination(along(mid, mid.km + ahead), mid.course + (Math.random() < 0.5 ? 90 : -90), 480), r: 0, full: 950, hdg: Math.random() * 360, age: 0, life: 190, kmh: 30 };
    storms.push(storm);
    group.forEach((s, i) => {
      s.doomed = storm;
      s.dueAt = t + STORM_WARNING_S + i * 2.5;
    });
    say(`${clock()} GMT · A storm is building right over the convoy.`);
  }
  const reachable = (p: LngLat, margin = 300) => AIRFIELDS.some((a) => distanceKm(a.at, p) < PLANE_RANGE_KM / 2 - margin);
  const atSea = (p: LngLat) => [p, ...[0, 90, 180, 270].map((b) => destination(p, b, 160))].every((q) => !isLand(q[0], q[1]));
  /** A convoy is blown the same way, so it stays a convoy. */
  let convoyDrift: [deg: number, km: number] | null = null;
  /** Where a ship has got to by the time anyone notices it is quiet: open sea, 500 to 950 km off, where a plane can reach. */
  function adrift(s: Ship): LngLat {
    if (s.convoy && convoyDrift) {
      const q = destination(s.pos, ...convoyDrift);
      if (atSea(q)) return q;
    }
    const tries = Array.from({ length: 60 }, () => [Math.random() * 360, ADRIFT_KM[0] + Math.random() * (ADRIFT_KM[1] - ADRIFT_KM[0])] as [number, number]);
    for (const good of [(q: LngLat) => reachable(q) && fixable(q), reachable, () => true]) {
      const hit = tries.find((v) => atSea(destination(s.pos, ...v)) && good(destination(s.pos, ...v)));
      if (!hit) continue;
      if (s.convoy) convoyDrift = hit;
      return destination(s.pos, ...hit);
    }
    return s.pos;
  }
  function goQuiet(s: Ship) {
    s.chat?.stop();
    s.chat = null;
    s.state = 'quiet';
    // The ring is where they dropped off the air. The storm has since carried them somewhere
    // else, so neither the ring nor the lane says where to search: only the antenna does.
    s.lastKnown = s.pos;
    s.pos = adrift(s);
    s.quietAt = t;
    s.battery = BATTERY_S * ease * (s.convoy ? 1.6 : 1);
    s.full = s.battery;
    s.drift = Math.random() * 360;
    s.color = PLOT_COLORS[calls % PLOT_COLORS.length];
    s.voice = calls % 2 ? 'caller-b' : 'caller-a';
    s.heard = false;
    s.trouble = WATCH_TROUBLE[calls % WATCH_TROUBLE.length];
    s.loop = sound.voiceLoop(s.voice, s.trouble);
    calls++;
    sound.plot();
    say(`${clock()} GMT · ${s.name} has gone quiet in the storm.`);
    // In the walkthrough, turn the globe to where it happened: a newcomer should not have to hunt for the ring.
    if (training) view.map.easeTo({ center: s.lastKnown, zoom: innerWidth < 900 ? 1.3 : 2.3, duration: 1600, padding: { top: 0, bottom: innerWidth < 900 ? 200 : 0, left: 0, right: 0 } });
  }
  function resolve(s: Ship, ok: boolean) {
    s.loop?.stop();
    s.loop = null;
    // Bearings taken on this ship are finished with.
    locks = locks.filter((l) => l.color !== s.color);
    if (ok) {
      s.state = 'saved';
      saved++;
      if (!training && !mem.friends.includes(s.name)) mem.friends = [...mem.friends, s.name].slice(-14);
      // Found: back on the lane, from about where the plane found them.
      s.km = Math.max(0, Math.min(s.len, distanceKm(s.from, s.pos)));
      s.doomed = undefined;
      chatter(s, ships.indexOf(s));
    } else {
      s.state = 'gone';
      lost++;
      // Remembered where they were, and a new ship takes the lane next shift.
      mem.lost = [...mem.lost, { name: s.name, at: s.pos }].slice(-6);
      mem.friends = mem.friends.filter((n) => n !== s.name);
      if (s.lane >= 0) mem.fleet[s.lane] = spare();
    }
    host.remember();
  }

  /** The caller shouts over the top of everything: this is heard whatever the antenna is doing. */
  const shout = (s: Ship, text: string) => sound.line('voice', s.name, text, s.voice);
  function fire(s: Ship, p: Plane) {
    const el = document.createElement('div');
    el.className = 'lv-flare';
    el.style.setProperty('--burn', `${FLARE_S * ease}s`);
    el.innerHTML = '<span class="lv-flare-star"></span><span class="m-label">flare · tap it</span>';
    const f: Flare = { ship: s, plane: p, life: FLARE_S * ease, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(s.pos).addTo(view.map) };
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      spot(f);
    });
    flares.push(f);
    p.state = 'circling';
    say(`${clock()} GMT · ${s.name} can hear the ${p.home.name} plane and has fired a flare. Tap it!`);
    shout(s, NEAR.flare);
    sound.plot();
    // Bring it into view if it went up somewhere you are not looking.
    const at = view.map.project(s.pos);
    const phone = innerWidth < 900;
    const c = view.map.getCenter();
    if (at.x < 60 || at.x > innerWidth - 60 || at.y < (phone ? 110 : 60) || at.y > innerHeight - (phone ? 260 : 60) || distanceKm([c.lng, c.lat], s.pos) > 7000)
      view.map.easeTo({ center: s.pos, duration: 500 });
  }
  function douse(f: Flare) {
    f.marker.remove();
    flares.splice(flares.indexOf(f), 1);
  }
  /** You saw it: the plane turns for the light. */
  function spot(f: Flare) {
    if (!flares.includes(f) || over) return;
    douse(f);
    f.plane.state = 'out';
    f.plane.target = f.ship.pos;
    say(`${clock()} GMT · ${f.plane.home.name} plane has the flare in sight and is turning in.`);
    sound.plot();
  }

  function step(dt: number) {
    t += dt;
    const hours = (dt * GAME_MIN_PER_SEC) / 60;
    while (nextCall < schedule.length && t >= schedule[nextCall].at - STORM_WARNING_S) {
      if (schedule[nextCall].convoy) brewConvoy();
      else brew();
      nextCall++;
    }
    if (night.id === 'flare' && flare !== (t >= FLARE_FROM && t < FLARE_TO)) {
      flare = !flare;
      say(flare ? `${clock()} GMT · Solar flare. Every station north of ${FLARE_LAT}° has gone deaf.` : `${clock()} GMT · The flare has passed. The northern stations can hear again.`);
      sound.plot();
    }
    // People you found on other nights say good evening.
    while (greeters.length && t >= 6 + 26 * (2 - greeters.length)) {
      const g = greeters.shift()!;
      if (g.state !== 'ok') continue;
      const text = `${g.name} to night shift: good evening. Still afloat, thanks to you.`;
      say(text);
      sound.line('voice', g.name.toUpperCase(), text);
    }
    for (const st of storms) {
      st.age += dt;
      st.c = destination(st.c, st.hdg, st.kmh * hours);
      // Lightning, more of it in a bigger storm.
      if (st.r > 120 && Math.random() < dt * 2.2 * (st.r / 600)) {
        flashes.push({ p: destination(st.c, Math.random() * 360, st.r * 0.85 * Math.sqrt(Math.random())), life: 0.16, r: 8 + Math.random() * 14 });
      }
      const grow = Math.min(1, st.age / STORM_WARNING_S);
      const fade = Math.min(1, Math.max(0, (st.life - st.age) / 25));
      st.r = st.full * grow * fade;
    }
    for (let i = storms.length - 1; i >= 0; i--) if (storms[i].age > storms[i].life) storms.splice(i, 1);
    for (let i = flashes.length - 1; i >= 0; i--) if ((flashes[i].life -= dt) <= 0) flashes.splice(i, 1);
    for (const s of ships) {
      if (s.state === 'ok' || s.state === 'saved') {
        s.km += s.dir * SHIP_KMH * hours;
        if (s.km > s.len || s.km < 0) {
          s.dir = s.dir === 1 ? -1 : 1;
          s.km = Math.max(0, Math.min(s.len, s.km));
        }
        s.pos = along(s, s.km);
        if (s.doomed && s.state === 'ok' && t >= s.dueAt!) goQuiet(s);
      } else if (s.state === 'quiet') {
        // In the walkthrough she stays put and her battery holds: there is time to learn.
        if (training) continue;
        s.pos = destination(s.pos, s.drift!, DRIFT_KMH * hours);
        s.battery! -= dt;
        if (s.battery! <= 0) {
          resolve(s, false);
          sound.transmit('lost');
          say(`${clock()} GMT · ${s.name}'s battery is gone. Nobody reached them.`);
        }
      }
    }
    for (const f of [...flares]) {
      const live = f.ship.state === 'quiet';
      // In the walkthrough a flare burns until it is tapped.
      if (live && (training || (f.life -= dt) > 0)) continue;
      douse(f);
      if (live) {
        sound.transmit('near');
        say(`${clock()} GMT · ${f.ship.name}'s flare has burned out. The ${f.plane.home.name} plane never saw it.`);
      }
      f.plane.state = 'back';
      f.plane.target = f.plane.home.at;
    }
    for (const p of planes) {
      if (p.state === 'idle' || p.state === 'circling') continue;
      if (p.state === 'out') {
        for (const s of quiet()) {
          // Only a plane that is coming their way: an engine heard is a flare promised.
          if (s.heard || Math.max(distanceKm(s.pos, p.pos), distanceKm(s.pos, p.target)) > EAR_KM * ease) continue;
          s.heard = true;
          say(`${clock()} GMT · ${s.name}: "I can hear the plane!"`);
          shout(s, NEAR.engine);
        }
      }
      const left = distanceKm(p.pos, p.target);
      const dark = inStorm(p.pos);
      if (dark !== !!p.dark) {
        p.dark = dark;
        if (p.state === 'out') say(`${clock()} GMT · ${p.home.name} plane ${dark ? 'has flown into the storm. No contact.' : 'is through the storm.'}`);
      }
      const go = PLANE_KMH * hours * (dark ? STORM_DRAG : 1);
      if (go < left) {
        p.pos = destination(p.pos, bearing(p.pos, p.target), go);
        p.flown += go;
        continue;
      }
      p.pos = p.target;
      if (p.state === 'back') {
        p.state = 'idle';
        p.flown = 0;
        continue;
      }
      const found = quiet().filter((s) => distanceKm(s.pos, p.pos) < SEARCH_KM * ease);
      if (found.length) {
        shout(found[0], NEAR.over);
        for (const s of found) {
          resolve(s, true);
          say(`${clock()} GMT · The ${p.home.name} plane has ${s.name} in sight. All safe.`);
        }
        sound.transmit('fix');
      } else {
        // Close enough to be heard: the caller sends up a flare, and the plane circles while it burns.
        const near = quiet()
          .filter((s) => !flares.some((f) => f.ship === s))
          .map((s) => ({ s, km: distanceKm(s.pos, p.pos) }))
          .sort((a, b) => a.km - b.km)[0];
        if (near && near.km < EAR_KM * ease) {
          fire(near.s, p);
          continue;
        }
        sound.transmit('near');
        misses++;
        say(`${clock()} GMT · ${p.home.name} plane: nothing here.${near && near.km < 1500 ? ` Something faint, maybe ${fmtKm(Math.round(near.km / 50) * 50)} off.` : ''}`);
      }
      p.state = 'back';
      p.target = p.home.at;
    }
    locks = locks.filter((l) => (l.age += dt) < LOCK_FADES_S);

    // What the antenna hears.
    strength = traffic = crackling = 0;
    hearing = chatting = null;
    const st = station;
    const open = st && !deaf(st) && !stormed(st);
    /** How well the beam picks up something at `p`: 1 dead ahead and close, 0 off the beam or out of range. */
    const pickup = (p: LngLat, lobe = LOBE_DEG) =>
      open ? Math.exp(-((angle(deg, bearing(st.at, p)) / lobe) ** 2)) * Math.max(0, Math.min(1, 1.25 - distanceKm(st.at, p) / HEAR_KM)) : 0;
    for (const s of ships) {
      if (s.state === 'quiet') {
        const sig = pickup(s.pos);
        s.loop?.set(sig ** 1.5 * 1.4);
        if (sig > strength) {
          strength = sig;
          hearing = s;
        }
      } else if (s.state !== 'gone') {
        // Everyone else is just talking. Quieter than a distress call, and it gives way to one.
        const sig = pickup(s.pos);
        s.chat?.set(sig ** 1.5 * 0.6);
        if (sig > traffic) {
          traffic = sig;
          chatting = s;
        }
      }
    }
    // Storms are heard as crackle from their own direction, and deafeningly from underneath.
    for (const storm of storms) if (storm.r > 60) crackling = Math.max(crackling, pickup(storm.c, 16));
    if (st && stormed(st)) crackling = 1;
    crackle?.set(crackling * 0.55);
    hiss?.set(!st ? 0.12 : deaf(st) ? 0.75 : 0.5 - 0.4 * Math.max(strength, traffic * 0.6));

    if (!over && training && saved) finish();
    if (!over && !training && t > SHIFT_S && !quiet().length && !ships.some((s) => s.doomed && s.state === 'ok')) finish();
  }

  // ---------------------------------------------------------------- drawing
  let litAt = -10;
  function draw() {
    const now = new Date(day + t * GAME_MIN_PER_SEC * 60000);
    view.setSun(now);
    // City lights come on as the night line passes; no need to look every frame.
    if (t - litAt > 1.5) {
      litAt = t;
      set('lv-cities', CITIES.filter((c) => sunAltitude(now, c) < -3).map((c) => point(c)));
    }
    // Aurora: a wavering ring round each magnetic pole, where it is dark. A flare pushes it out and turns it red.
    const reach = flare ? 3300 : 2300;
    set(
      'lv-aurora',
      GEOMAGNETIC_POLES.flatMap((pole, k) => {
        const runs: LngLat[][] = [[]];
        for (let b = 0; b <= 360; b += 5) {
          const rad = (b * Math.PI) / 180;
          const p = destination(pole, b, reach + 190 * Math.sin(rad * 3 + t * 0.35 + k) + 90 * Math.sin(rad * 7 - t * 0.5));
          if (sunAltitude(now, p) < -5) runs[runs.length - 1].push(p);
          else if (runs[runs.length - 1].length) runs.push([]);
        }
        const pulse = 0.75 + 0.25 * Math.sin(t * 1.3 + k);
        return runs
          .filter((r) => r.length > 1)
          .map((r) => line(r, { color: flare ? '#ff8fb8' : '#7dffb5', glow: (flare ? 0.5 : 0.36) * pulse, core: (flare ? 0.6 : 0.35) * pulse }));
      }),
    );
    set('lv-wakes', ships.filter((s) => s.state === 'ok' || s.state === 'saved').map((s) => line([along(s, Math.max(0, Math.min(s.len, s.km - s.dir * 260))), s.pos])));
    set('lv-flash', flashes.map((f) => point(f.p, { r: f.r, o: Math.min(1, f.life / 0.08) * 0.9 })));
    set('lv-lost', mem.lost.map((l) => point(l.at, { label: `${l.name}, lost` })));
    set('lv-ships', ships.filter((s) => s.state === 'ok' || s.state === 'saved').map((s) => point(s.pos, { name: s.name, color: s.state === 'saved' || mem.friends.includes(s.name) ? '#5ee6d0' : '#dfe6f5' })));
    set('lv-ghosts', quiet().map((s) => point(s.lastKnown!, { color: s.color, label: `${s.name} · last seen` })));
    set('lv-storms', storms.filter((s) => s.r > 20).flatMap((s) => [disc(s.c, s.r, { edge: true }), disc(s.c, s.r * 0.62), disc(s.c, s.r * 0.3)]));
    set('lv-locks', locks.map((l) => line(ray(l.from, l.deg), { color: l.color, fade: Math.max(0.12, 1 - l.age / LOCK_FADES_S) })));
    set('lv-beam', station ? [line(ray(station.at, deg), { w: 1.5 + 5 * strength, o: 0.35 + 0.6 * strength })] : []);
    const flying = planes.filter((p) => p.state !== 'idle');
    set('lv-planes', flying.map((p) => point(p.pos, { o: p.dark ? 0.35 : 1 })));
    // No contact, no track: a plane inside a storm is flying on its last orders.
    set('lv-routes', flying.filter((p) => !p.dark).map((p) => line(greatCircle(p.pos, p.target, 24))));
  }

  // ---------------------------------------------------------------- the desk
  const root = $('#live');
  const calls$ = $('#lv-calls');
  const send$ = $('#lv-send');
  let lastCalls = '';
  let lastSend = '';
  function hud() {
    $('#lv-clock').textContent = `${clock()} GMT`;
    // Stations round the back of the globe are hidden, so they cannot be seen or clicked through it.
    const centre = view.map.getCenter();
    markers.forEach((m, i) => {
      const el = m.getElement();
      el.classList.toggle('deaf', deaf(STATIONS[i]) || stormed(STATIONS[i]));
      el.style.display = distanceKm([centre.lng, centre.lat], STATIONS[i].at) < 8600 ? '' : 'none';
    });
    for (const f of flares) f.marker.getElement().style.display = distanceKm([centre.lng, centre.lat], f.ship.pos) < 8600 ? '' : 'none';
    $('#lv-score').textContent = `${saved} found · ${lost} lost`;
    $('#lv-shift').style.width = training ? '0%' : `${Math.min(100, (100 * t) / SHIFT_S)}%`;
    coach();
    const html =
      quiet()
        .map(
          (s) => `<li style="--c:${s.color}"><b>${esc(s.name)}</b><span class="lv-batt"><i class="${s.battery! < 35 ? 'low' : ''}" style="width:${(100 * s.battery!) / s.full!}%"></i></span></li>`,
        )
        .join('') || '<li class="lv-none">All ships answering.</li>';
    if (html !== lastCalls) calls$.innerHTML = lastCalls = html;
    $('#lv-feed').innerHTML = feed.map((f) => `<li>${esc(f)}</li>`).join('');

    $('#lv-station').textContent = station ? station.name : 'No station';
    $('#lv-deg').textContent = station ? `${String(Math.round(deg) % 360).padStart(3, '0')}°` : '---';
    $('#lv-needle').style.transform = `rotate(${deg}deg)`;
    $('#lv-dial').setAttribute('aria-valuenow', String(Math.round(deg) % 360));
    const shown = Math.max(0, Math.min(1, Math.max(strength, traffic * 0.5) + (station ? (Math.random() - 0.5) * 0.05 : 0)));
    $('#lv-meter').style.width = `${shown * 100}%`;
    $('#lv-hear').textContent = !station
      ? ''
      : deaf(station)
        ? 'Deaf. Nothing but the flare.'
        : stormed(station)
          ? 'Lightning overhead. Nothing but crackle.'
          : strength > 0.55 && hearing
            ? `Distress: ${hearing.name}.`
            : strength > 0.2
              ? 'Something faint, and frightened…'
              : traffic > 0.5 && chatting
                ? `Routine traffic: ${chatting.name}.`
                : crackling > 0.4
                  ? 'Storm crackle.'
                  : 'Static.';
    ($('#lv-lock') as HTMLButtonElement).disabled = !station;

    const fresh = locks.filter((l) => l.age < LOCK_FADES_S);
    $('#lv-hint').textContent = flares.length
      ? 'A flare is up. Tap it on the map before it burns out.'
      : !quiet().length
      ? 'Watch the lanes. Storms are where ships go quiet.'
      : !station || deaf(station) || stormed(station)
        ? `Pick a station near the ring where the ship was last seen${flare ? ', south of the flare' : station && stormed(station) ? ', clear of the storm' : ''}.`
        : fresh.length === 0
          ? 'Swing the antenna until the voice is loudest, then lock the bearing.'
          : fresh.length === 1
            ? 'Now a second station, for a line that crosses the first.'
            : !mark
              ? planes.some((p) => p.state === 'out')
                ? 'Plane on its way. Keep listening: if the voice has moved, mark again and turn the plane.'
                : 'Mark the map where the lines cross.'
              : 'Send a plane. The ship is still drifting, so do not wait.';

    let sendHtml = '';
    if (mark) {
      const m = mark;
      const idle = planes
        .filter((p) => p.state === 'idle')
        .map((p) => ({ p, km: distanceKm(p.home.at, m) }))
        .filter((x) => x.km < PLANE_RANGE_KM / 2)
        .sort((a, b) => a.km - b.km)
        .slice(0, 3);
      // A plane inside a storm cannot be told anything.
      const out = planes.filter((p) => p.state === 'out' && !p.dark && p.flown + distanceKm(p.pos, m) + distanceKm(m, p.home.at) < PLANE_RANGE_KM);
      /** Flying time from a to the mark, counting how much of the way lies under storms as they stand now. */
      const eta = (a: LngLat) => {
        const path = greatCircle(a, m, 24);
        const km = distanceKm(a, m);
        const slow = path.filter(inStorm).length / path.length;
        const secs = ((km * (1 - slow) + (km * slow) / STORM_DRAG) / PLANE_KMH) * (60 / GAME_MIN_PER_SEC);
        return `${Math.max(1, Math.round(secs))} s${slow > 0.25 ? ' · through the storm' : ''}`;
      };
      sendHtml =
        out.map((p) => `<button class="btn sm" data-plane="${p.home.id}">Turn the ${esc(p.home.name)} plane · ${eta(p.pos)}</button>`).join('') +
        idle.map((x) => `<button class="btn sm" data-plane="${x.p.home.id}">Launch from ${esc(x.p.home.name)} · ${eta(x.p.home.at)}</button>`).join('');
      if (!sendHtml) sendHtml = '<p class="lv-none">No plane can reach that mark.</p>';
    }
    if (sendHtml !== lastSend) send$.innerHTML = lastSend = sendHtml;
  }

  function pick(s: Place) {
    station = s;
    markers.forEach((m, i) => m.getElement().classList.toggle('sel', STATIONS[i] === s));
    sound.plot();
  }
  function lock() {
    if (!station) return;
    locks.push({ from: station.at, deg, age: 0, color: strength > 0.3 && hearing ? hearing.color! : '#9aa3b8' });
    sound.plot();
  }
  function turn(by: number) {
    deg = (deg + by + 360) % 360;
  }
  function dispatch(id: string) {
    const p = planes.find((x) => x.home.id === id);
    if (!p || !mark) return;
    const turned = p.state === 'out';
    p.state = 'out';
    p.target = mark;
    say(`${clock()} GMT · ${p.home.name} plane ${turned ? 'turning for the new mark' : 'is away'}.`);
    mark = null;
    view.setPin(null);
    sound.plot();
  }

  /** The walkthrough: say what to do next, and wait for it to be done. */
  let misses = 0;
  function coach() {
    const card = $('#lv-coach');
    card.hidden = !training || over;
    // One voice at a time: the card speaks for the walkthrough, the line under the antenna for a real shift.
    $('#lv-hint').hidden = training;
    if (card.hidden) return;
    // On a phone the card sits just above the antenna panel, however tall that has grown.
    card.style.setProperty('--desk', `${$('.lv-desk').offsetHeight}px`);
    const s = quiet()[0];
    const tap = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
    // Bearings that were locked on her voice, from different stations.
    const good = s ? new Set(locks.filter((l) => l.color === s.color).map((l) => l.from.join())).size : 0;
    const wasted = s ? locks.some((l) => l.color !== s.color) : false;
    const flying = planes.some((p) => p.state === 'out');
    const fromHere = !!s && !!station && locks.some((l) => l.color === s.color && l.from === station!.at);
    const [n, title, text] = !s
      ? [1, 'The watch', 'Every dot is a ship on its lane, and every one is talking. A storm is building over one of them. Watch for it.']
      : flares.length
        ? [6, 'A flare!', `She heard the engine and fired a flare. ${tap} it on the map.`]
        : flying
          ? [6, 'Help is on its way', 'If the plane passes close she will hear the engine and fire a flare. Be ready to tap it.']
          : mark
            ? [6, 'Send help', 'Launch a plane with one of the buttons below the antenna. The nearest airfield is listed first, with its flying time.']
            : good >= 2
              ? [5, 'Mark it', `${misses ? 'The plane found nothing there. ' : ''}She is where the two coloured lines cross. ${tap} the map at that spot.`]
              : !station || deaf(station) || stormed(station)
                ? [2, 'Pick a station', `${s.name} has gone quiet. The ring shows where she was last heard. The storm has carried her off since then, so the ring is only where to start listening. ${tap} a listening station near it: the small teal diamonds.${station ? ' Not that one: it has the storm overhead and hears only lightning.' : ''}`]
                : good === 1 && fromHere
                  ? [4, 'A second line', `One line says which way she is, not how far. ${tap} another station, well off to one side of this one.`]
                  : strength > 0.55
                    ? [good ? 4 : 3, 'Lock it', 'That is her. Lock the bearing with the button, or press Space.']
                    : [good ? 4 : 3, good ? 'Find her again' : 'Find her voice', `Turn the antenna: drag the dial, or use the left and right arrow keys. When the beam points at her, her voice rises out of the static and the bar fills.${sound.isOn() ? '' : ' Sound is off, so watch the bar, or turn sound on at the top.'}${wasted && !good ? ' Your last lock was on static: it is the grey line. Find the voice first.' : ''}`];
    $('#lv-coach-step').textContent = `Step ${n} of 6`;
    $('#lv-coach-title').textContent = title as string;
    const t$ = $('#lv-coach-text');
    if (t$.textContent !== text) t$.textContent = text as string;
  }

  function finish() {
    over = true;
    if (training) {
      // Nothing about a walkthrough is kept, except that it was done.
      mem.trained = true;
      host.remember();
      $('#lv-coach').hidden = true;
      $('#lv-end-title').textContent = 'That is a rescue';
      $('#lv-end-text').textContent = 'A real shift is six minutes of that. Several ships go quiet at once, each on a battery that lasts about two minutes. They keep drifting, so a bearing goes stale. And storms get in the way of stations and planes alike. Everything else is what you just did.';
      $('#lv-again').textContent = 'Start a real shift';
      $('#lv-end').hidden = false;
      return;
    }
    $('#lv-again').textContent = 'Another shift';
    for (const f of [...flares]) douse(f);
    for (const p of planes) if (p.state === 'circling') p.state = 'back';
    const before = mem.best;
    mem.best = Math.max(mem.best, saved);
    mem.shifts++;
    host.remember();
    const best = Math.max(before, saved);
    $('#lv-end-title').textContent = saved === calls ? 'Everyone came home' : saved ? 'Sunrise' : 'A bad night';
    $('#lv-end-text').textContent =
      `${night.name}. ${calls} ships went quiet on your shift and you found ${saved}.` +
      (best > saved ? ` Your best is ${best}.` : saved ? ' That is your best shift.' : '') +
      (lost ? ' The ones nobody reached are marked on the map, and new ships will take their lanes.' : '');
    $('#lv-end').hidden = false;
  }

  // ---------------------------------------------------------------- wiring
  install(view);
  set('lv-lanes', LANES.map(([a, b]) => line(greatCircle(P[a], P[b], 64))));
  view.clear();
  const markers = STATIONS.map((s) => {
    const el = document.createElement('div');
    el.className = 'place place-station lv-st';
    el.innerHTML = '<span class="place-dot"></span><span class="m-label"></span>';
    el.querySelector('.m-label')!.textContent = s.name;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      pick(s);
    });
    // Reachable without a mouse.
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `Listen from ${s.name}`);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      pick(s);
    });
    return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(s.at).addTo(view.map);
  });
  const oldPin = view.onPin;
  view.pinEnabled = true;
  view.onPin = (p) => (mark = p);
  let hiss = sound.hissLoop();
  let crackle = sound.crackleLoop();
  ships.forEach(chatter);
  // Sound switched on part-way through a shift: start whatever could not start before.
  const retune = window.setInterval(() => {
    hiss ??= sound.hissLoop();
    crackle ??= sound.crackleLoop();
    ships.forEach((s, i) => {
      if ((s.state === 'ok' || s.state === 'saved') && !s.chat) chatter(s, i);
      if (s.state === 'quiet' && !s.loop && s.voice) s.loop = sound.voiceLoop(s.voice, s.trouble!);
    });
  }, 1500);
  // The map's own arrow keys would pan and spin the globe while they turn the antenna.
  view.map.keyboard.disable();
  send$.innerHTML = calls$.innerHTML = '';
  sound.setBed(false);
  $('#lv-end').hidden = true;
  $('#lv-night').textContent = training ? 'Walkthrough: one ship, no clock' : night.name;
  say(training ? 'A quiet night to learn on. Follow the card.' : night.blurb);
  $('#lv-coach').hidden = !training;
  root.hidden = false;
  view.map.easeTo({ zoom: innerWidth < 900 ? 0.9 : 1.9, duration: 1200, padding: { top: 0, bottom: innerWidth < 900 ? 200 : 0, left: 0, right: 0 } });

  const dial = $('#lv-dial');
  const aim = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect();
    deg = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI;
    deg = (deg + 360) % 360;
  };
  const listeners = new AbortController();
  const on = { signal: listeners.signal };
  dial.addEventListener('pointerdown', (e) => { dial.setPointerCapture(e.pointerId); aim(e); }, on);
  dial.addEventListener('pointermove', (e) => { if (dial.hasPointerCapture(e.pointerId)) aim(e); }, on);
  dial.addEventListener('wheel', (e) => { e.preventDefault(); turn(Math.sign(e.deltaY)); }, { ...on, passive: false });
  $('#lv-lock').addEventListener('click', lock, on);
  $('#lv-minus').addEventListener('click', () => turn(-1), on);
  $('#lv-plus').addEventListener('click', () => turn(1), on);
  send$.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-plane]')?.dataset.plane;
    if (id) dispatch(id);
  }, on);
  document.addEventListener('keydown', (e) => {
    if (over || (e.target as HTMLElement).closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      turn((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
      e.preventDefault();
    } else if (e.key === ' ' || e.key === 'Enter') {
      if ((e.target as HTMLElement).closest('button')) return;
      lock();
      e.preventDefault();
    }
  }, on);

  // For the browser tests, which cannot hear: a way to see what the antenna should find.
  if (import.meta.env.DEV) (window as unknown as { __live: unknown }).__live = { ships, planes, storms, flares, mem, map: view.map, clock: () => t };
  let raf = 0;
  let last = performance.now();
  let drawn = 0;
  const frame = (now: number) => {
    // A hidden tab stops the clock rather than letting a night go by unseen.
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    if (!over) step(dt);
    if (now - drawn > 66) {
      drawn = now;
      draw();
      hud();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  // A hidden tab stops the clock, so it should stop the voices too.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    hiss?.set(0);
    crackle?.set(0);
    ships.forEach((s) => (s.loop?.set(0), s.chat?.set(0)));
  }, on);

  const stop = () => {
    cancelAnimationFrame(raf);
    clearInterval(retune);
    view.map.keyboard.enable();
    listeners.abort();
    hiss?.stop();
    crackle?.stop();
    ships.forEach((s) => {
      s.loop?.stop();
      s.chat?.stop();
    });
    markers.forEach((m) => m.remove());
    flares.forEach((f) => f.marker.remove());
    for (const id of SOURCES) set(id, []);
    view.onPin = oldPin;
    view.clear();
    root.hidden = true;
  };
  $('#lv-back').addEventListener('click', () => { stop(); host.exit(); }, on);
  $('#lv-end-back').addEventListener('click', () => { stop(); host.exit(); }, on);
  $('#lv-again').addEventListener('click', () => { stop(); startLive({ ...host, training: false }); }, on);
  $('#lv-learn').addEventListener('click', () => { stop(); startLive({ ...host, training: true }); }, on);
  $('#lv-coach-skip').addEventListener('click', () => {
    mem.trained = true;
    host.remember();
    stop();
    startLive({ ...host, training: false });
  }, on);
  $('#lv-learn').hidden = training;
}
