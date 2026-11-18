/**
 * Open water: a live shift. The globe runs on its own clock: ships work the lanes,
 * storms bloom and drift, the night line sweeps round. A ship that sails into a storm
 * goes quiet. You find it by swinging a station's antenna until the voice comes out
 * of the static, lock bearings from two stations, and send a search plane to where
 * they cross, before the ship's battery dies. It keeps drifting while you work.
 */
import type { GeoJSONSource } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import { bearing, destination, distanceKm, fmtKm, greatCircle, hhmm, splitAntimeridian, type LngLat } from './geo';
import { PLOT_COLORS, type StoryMap } from './map';
import * as sound from './sound';
import { STATIONS, WATCH_TROUBLE, type Place } from './story';

// ---- how the world runs. Distances are real; speeds are not, so that six minutes holds a day.
const GAME_MIN_PER_SEC = 4;
const SHIP_KMH = 140;
const PLANE_KMH = 900;
const DRIFT_KMH = 30;
const PLANE_RANGE_KM = 6500;
const SEARCH_KM = 220;
const HEAR_KM = 6000;
const BEAM_KM = 7000;
const LOBE_DEG = 8;
const BATTERY_S = 140;
const LOCK_FADES_S = 70;
/** When each ship goes quiet, in seconds into the shift. */
const CALLS_AT = [10, 62, 108, 150, 190, 228, 262];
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
const NAMES = ['Bulbul', 'Koel', 'Hornbill', 'Sarus', 'Neelkanth', 'Chakor', 'Hudhud', 'Baaz', 'Papiha', 'Titar', 'Shikra', 'Mayura', 'Maina', 'Cheel', 'Bagula', 'Tota', 'Garud', 'Saras', 'Kabutar', 'Lalmunia'];
const AIRFIELDS = STATIONS.filter((s) => s.id !== 'cmb');

interface Ship {
  name: string;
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
  drift?: number;
  color?: string;
  loop?: sound.Loop | null;
  /** The storm this ship is sailing into. */
  doomed?: Storm;
}
interface Storm { c: LngLat; r: number; full: number; hdg: number; age: number; life: number }
interface Plane { home: Place; pos: LngLat; target: LngLat; state: 'idle' | 'out' | 'back'; flown: number }
interface Lock { from: LngLat; deg: number; age: number; color: string }

export interface LiveHost {
  view: StoryMap;
  /** 1 is standard; more is more forgiving. */
  leniency: number;
  best: number;
  finished(saved: number, calls: number): void;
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
function disc(c: LngLat, km: number): GeoJSON.Feature {
  const ring: LngLat[] = [];
  for (let b = 0; b <= 360; b += 10) {
    const [lng, lat] = destination(c, b, km);
    ring.push([lng + (lng - c[0] > 180 ? -360 : lng - c[0] < -180 ? 360 : 0), lat]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

const SOURCES = ['lv-lanes', 'lv-storms', 'lv-locks', 'lv-beam', 'lv-routes', 'lv-ghosts', 'lv-ships', 'lv-planes'];
function install(view: StoryMap) {
  const m = view.map;
  if (m.getSource('lv-ships')) return;
  for (const id of SOURCES) m.addSource(id, { type: 'geojson', data: fc([]) });
  m.addLayer({ id: 'lv-lanes', type: 'line', source: 'lv-lanes', paint: { 'line-color': '#8fd3ff', 'line-width': 1, 'line-opacity': 0.13, 'line-dasharray': [2, 3] } });
  m.addLayer({ id: 'lv-storms', type: 'fill', source: 'lv-storms', paint: { 'fill-color': '#b9a6ff', 'fill-opacity': 0.2 } });
  m.addLayer({ id: 'lv-storms-edge', type: 'line', source: 'lv-storms', paint: { 'line-color': '#d9ceff', 'line-width': 1.5, 'line-opacity': 0.55, 'line-blur': 2 } });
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
  m.addLayer({ id: 'lv-planes', type: 'circle', source: 'lv-planes', paint: { 'circle-radius': 5, 'circle-color': '#5ee6d0', 'circle-stroke-color': '#eafffb', 'circle-stroke-width': 1.5 } });
}

export function startLive(host: LiveHost): void {
  const { view } = host;
  const set = (id: string, features: GeoJSON.Feature[]) => (view.map.getSource(id) as GeoJSONSource | undefined)?.setData(fc(features));
  const day = Date.UTC(2026, 10, 18, 17, 0);

  // ---------------------------------------------------------------- the world
  const ships: Ship[] = LANES.map(([a, b], i) => {
    const from = P[a];
    const len = distanceKm(from, P[b]);
    const km = len * (0.12 + 0.76 * Math.random());
    const course = bearing(from, P[b]);
    return { name: NAMES[i % NAMES.length], from, course, len, km, dir: Math.random() < 0.5 ? 1 : -1, pos: destination(from, course, km), state: 'ok' };
  });
  const storms: Storm[] = [];
  const planes: Plane[] = AIRFIELDS.map((home) => ({ home, pos: home.at, target: home.at, state: 'idle', flown: 0 }));
  let locks: Lock[] = [];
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
  const feed: string[] = [];
  const say = (text: string) => {
    feed.unshift(text);
    feed.length = Math.min(feed.length, 4);
  };
  const quiet = () => ships.filter((s) => s.state === 'quiet');
  const along = (s: Ship, km: number) => destination(s.from, s.course, km);
  const clock = () => hhmm(Math.floor(((day / 60000) % 1440) + t * GAME_MIN_PER_SEC) % 1440);

  /** Can two stations take usefully different bearings on this spot? */
  const fixable = (p: LngLat) => {
    const near = STATIONS.filter((s) => distanceKm(s.at, p) < HEAR_KM * 0.8);
    return near.some((a) => near.some((b) => a !== b && Math.min(angle(bearing(p, a.at), bearing(p, b.at)), 180 - angle(bearing(p, a.at), bearing(p, b.at))) > 30));
  };

  /** A storm blooms on a ship's course a little before that ship is due to go quiet. */
  function brew() {
    const ahead = (STORM_WARNING_S * GAME_MIN_PER_SEC * SHIP_KMH) / 60;
    const ok = ships.filter((s) => s.state === 'ok' && !s.doomed);
    const pool = ok.filter((s) => {
      const km = s.km + s.dir * ahead;
      return km > 200 && km < s.len - 200 && fixable(along(s, km));
    });
    const ship = (pool.length ? pool : ok)[Math.floor(Math.random() * (pool.length || ok.length))];
    if (!ship) return;
    const c = along(ship, Math.max(0, Math.min(ship.len, ship.km + ship.dir * ahead)));
    ship.doomed = { c: destination(c, Math.random() * 360, 120), r: 0, full: 520 + Math.random() * 320, hdg: Math.random() * 360, age: 0, life: 150 };
    storms.push(ship.doomed);
  }
  function goQuiet(s: Ship) {
    s.state = 'quiet';
    s.lastKnown = s.pos;
    s.quietAt = t;
    s.battery = BATTERY_S * host.leniency;
    s.drift = Math.random() * 360;
    s.color = PLOT_COLORS[calls % PLOT_COLORS.length];
    s.loop = sound.voiceLoop(calls % 2 ? 'caller-b' : 'caller-a', WATCH_TROUBLE[calls % WATCH_TROUBLE.length]);
    calls++;
    sound.plot();
    say(`${clock()} Z · ${s.name} has gone quiet in the storm.`);
  }
  function resolve(s: Ship, ok: boolean) {
    s.loop?.stop();
    s.loop = null;
    if (ok) {
      s.state = 'saved';
      saved++;
      // Found: back on the lane, from about where the plane found them.
      s.km = Math.max(0, Math.min(s.len, distanceKm(s.from, s.pos)));
      s.doomed = undefined;
    } else {
      s.state = 'gone';
      lost++;
    }
  }

  function step(dt: number) {
    t += dt;
    const hours = (dt * GAME_MIN_PER_SEC) / 60;
    while (nextCall < CALLS_AT.length && t >= CALLS_AT[nextCall] - STORM_WARNING_S) {
      brew();
      nextCall++;
    }
    for (const st of storms) {
      st.age += dt;
      st.c = destination(st.c, st.hdg, 45 * hours);
      const grow = Math.min(1, st.age / STORM_WARNING_S);
      const fade = Math.min(1, Math.max(0, (st.life - st.age) / 25));
      st.r = st.full * grow * fade;
    }
    for (let i = storms.length - 1; i >= 0; i--) if (storms[i].age > storms[i].life) storms.splice(i, 1);
    for (const s of ships) {
      if (s.state === 'ok' || s.state === 'saved') {
        s.km += s.dir * SHIP_KMH * hours;
        if (s.km > s.len || s.km < 0) {
          s.dir = s.dir === 1 ? -1 : 1;
          s.km = Math.max(0, Math.min(s.len, s.km));
        }
        s.pos = along(s, s.km);
        if (s.doomed && s.state === 'ok' && s.doomed.age >= STORM_WARNING_S) goQuiet(s);
      } else if (s.state === 'quiet') {
        s.pos = destination(s.pos, s.drift!, DRIFT_KMH * hours);
        s.battery! -= dt;
        if (s.battery! <= 0) {
          resolve(s, false);
          sound.transmit('lost');
          say(`${clock()} Z · ${s.name}'s battery is gone. Nobody reached them.`);
        }
      }
    }
    for (const p of planes) {
      if (p.state === 'idle') continue;
      const left = distanceKm(p.pos, p.target);
      const go = PLANE_KMH * hours;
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
      const found = quiet().filter((s) => distanceKm(s.pos, p.pos) < SEARCH_KM * host.leniency);
      if (found.length) {
        for (const s of found) {
          resolve(s, true);
          say(`${clock()} Z · The ${p.home.name} plane has ${s.name} in sight. All safe.`);
        }
        sound.transmit('fix');
      } else {
        const nearest = quiet().map((s) => distanceKm(s.pos, p.pos)).sort((a, b) => a - b)[0];
        sound.transmit('near');
        say(`${clock()} Z · ${p.home.name} plane: nothing here.${nearest !== undefined && nearest < 900 ? ` Something faint, maybe ${fmtKm(Math.round(nearest / 50) * 50)} off.` : ''}`);
      }
      p.state = 'back';
      p.target = p.home.at;
    }
    locks = locks.filter((l) => (l.age += dt) < LOCK_FADES_S);

    // What the antenna hears.
    strength = 0;
    hearing = null;
    for (const s of quiet()) {
      let sig = 0;
      if (station) {
        const reach = Math.max(0, Math.min(1, 1.25 - distanceKm(station.at, s.pos) / HEAR_KM));
        sig = Math.exp(-((angle(deg, bearing(station.at, s.pos)) / LOBE_DEG) ** 2)) * reach;
      }
      s.loop?.set(sig ** 1.5 * 1.4);
      if (sig > strength) {
        strength = sig;
        hearing = s;
      }
    }
    hiss?.set(station ? 0.5 - 0.4 * strength : 0.12);

    if (!over && t > SHIFT_S && !quiet().length && !ships.some((s) => s.doomed && s.state === 'ok')) finish();
  }

  // ---------------------------------------------------------------- drawing
  function draw() {
    view.setSun(new Date(day + t * GAME_MIN_PER_SEC * 60000));
    set('lv-ships', ships.filter((s) => s.state === 'ok' || s.state === 'saved').map((s) => point(s.pos, { name: s.name, color: s.state === 'saved' ? '#5ee6d0' : '#dfe6f5' })));
    set('lv-ghosts', quiet().map((s) => point(s.lastKnown!, { color: s.color, label: `${s.name} · last seen` })));
    const flicker = 0.75 + 0.25 * Math.sin(t * 9);
    set('lv-storms', storms.filter((s) => s.r > 20).map((s) => disc(s.c, s.r * (0.97 + 0.03 * flicker))));
    set('lv-locks', locks.map((l) => line(ray(l.from, l.deg), { color: l.color, fade: Math.max(0.12, 1 - l.age / LOCK_FADES_S) })));
    set('lv-beam', station ? [line(ray(station.at, deg), { w: 1.5 + 5 * strength, o: 0.35 + 0.6 * strength })] : []);
    const flying = planes.filter((p) => p.state !== 'idle');
    set('lv-planes', flying.map((p) => point(p.pos)));
    set('lv-routes', flying.map((p) => line(greatCircle(p.pos, p.target, 24))));
  }

  // ---------------------------------------------------------------- the desk
  const root = $('#live');
  const calls$ = $('#lv-calls');
  const send$ = $('#lv-send');
  let lastCalls = '';
  let lastSend = '';
  function hud() {
    $('#lv-clock').textContent = `${clock()} Z`;
    $('#lv-score').textContent = `${saved} found · ${lost} lost`;
    $('#lv-shift').style.width = `${Math.min(100, (100 * t) / SHIFT_S)}%`;
    const html =
      quiet()
        .map(
          (s) => `<li style="--c:${s.color}"><b>${esc(s.name)}</b><span class="lv-batt"><i class="${s.battery! < 35 ? 'low' : ''}" style="width:${(100 * s.battery!) / (BATTERY_S * host.leniency)}%"></i></span></li>`,
        )
        .join('') || '<li class="lv-none">All ships answering.</li>';
    if (html !== lastCalls) calls$.innerHTML = lastCalls = html;
    $('#lv-feed').innerHTML = feed.map((f) => `<li>${esc(f)}</li>`).join('');

    $('#lv-station').textContent = station ? station.name : 'No station';
    $('#lv-deg').textContent = station ? `${String(Math.round(deg) % 360).padStart(3, '0')}°` : '---';
    $('#lv-needle').style.transform = `rotate(${deg}deg)`;
    const shown = Math.max(0, Math.min(1, strength + (station ? (Math.random() - 0.5) * 0.05 : 0)));
    $('#lv-meter').style.width = `${shown * 100}%`;
    $('#lv-hear').textContent = !station ? '' : strength > 0.55 && hearing ? `That is ${hearing.name}.` : strength > 0.2 ? 'Something there…' : 'Static.';
    ($('#lv-lock') as HTMLButtonElement).disabled = !station;

    const fresh = locks.filter((l) => l.age < LOCK_FADES_S);
    $('#lv-hint').textContent = !quiet().length
      ? 'Watch the lanes. Storms are where ships go quiet.'
      : !station
        ? 'Pick a station near the ring where the ship was last seen.'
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
      const out = planes.filter((p) => p.state === 'out' && p.flown + distanceKm(p.pos, m) + distanceKm(m, p.home.at) < PLANE_RANGE_KM);
      const eta = (km: number) => `${Math.max(1, Math.round((km / PLANE_KMH) * (60 / GAME_MIN_PER_SEC)))} s`;
      sendHtml =
        out.map((p) => `<button class="btn sm" data-plane="${p.home.id}">Turn the ${esc(p.home.name)} plane · ${eta(distanceKm(p.pos, m))}</button>`).join('') +
        idle.map((x) => `<button class="btn sm" data-plane="${x.p.home.id}">Launch from ${esc(x.p.home.name)} · ${eta(x.km)}</button>`).join('');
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
    say(`${clock()} Z · ${p.home.name} plane ${turned ? 'turning for the new mark' : 'is away'}.`);
    mark = null;
    view.setPin(null);
    sound.plot();
  }

  function finish() {
    over = true;
    host.finished(saved, calls);
    const best = Math.max(host.best, saved);
    $('#lv-end-title').textContent = saved === calls ? 'Everyone came home' : saved ? 'Sunrise' : 'A bad night';
    $('#lv-end-text').textContent = `${calls} ships went quiet on your shift. You found ${saved}.${best > saved ? ` Your best is ${best}.` : saved ? ' That is your best shift.' : ''}`;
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
      // Round the back of the globe a station is hidden, and a click there is a click on the sea.
      if (el.style.opacity !== '' && Number(el.style.opacity) < 0.5) return;
      e.stopPropagation();
      pick(s);
    });
    return new maplibregl.Marker({ element: el, anchor: 'center', opacityWhenCovered: '0' }).setLngLat(s.at).addTo(view.map);
  });
  const oldPin = view.onPin;
  view.pinEnabled = true;
  view.onPin = (p) => (mark = p);
  const hiss = sound.hissLoop();
  sound.setBed(false);
  $('#lv-end').hidden = true;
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
  if (import.meta.env.DEV) (window as unknown as { __live: unknown }).__live = { ships, planes, storms, map: view.map, clock: () => t };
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

  const stop = () => {
    cancelAnimationFrame(raf);
    listeners.abort();
    hiss?.stop();
    ships.forEach((s) => s.loop?.stop());
    markers.forEach((m) => m.remove());
    for (const id of SOURCES) set(id, []);
    view.onPin = oldPin;
    view.clear();
    root.hidden = true;
  };
  $('#lv-back').addEventListener('click', () => { stop(); host.exit(); }, on);
  $('#lv-end-back').addEventListener('click', () => { stop(); host.exit(); }, on);
  $('#lv-again').addEventListener('click', () => { stop(); startLive({ ...host, best: Math.max(host.best, saved) }); }, on);
}
