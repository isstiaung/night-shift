import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre v6 resolves its worker relative to its own module, which Vite's dep
// pre-bundling breaks. Point it at the self-contained worker file explicitly.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  darknessPolygon,
  destination,
  fmtKm,
  greatCircle,
  splitAntimeridian,
  sunPosition,
  type LngLat,
} from './geo';
import type { Chapter, Craft, Place } from './story';
import { BOX, INDIA_VIEW } from './borders.gen';

maplibregl.setWorkerUrl(workerUrl);

export type Plot =
  | { id: string; kind: 'bearing'; label: string; fromId: string; from: LngLat; deg: number }
  | { id: string; kind: 'ring'; label: string; center: LngLat; km: number };

/** A point on the way someone has come: a start, a stop, or an earlier position. */
export interface TrailPoint {
  at: LngLat;
  name?: string;
}

/** Small drawings for the true-position marker, on a 24-unit grid. */
const CRAFT: Record<Craft, string> = {
  plane: '<path class="solid" d="M12 2l1.5 7 8.5 4v2l-8.5-2-.5 6 3 2v1l-4-1-4 1v-1l3-2-.5-6L2 15v-2l8.5-4z"/>',
  boat: '<path d="M12 3v12M12 4l6 10h-6M11 6l-5 8h5"/><path class="solid" d="M3 16h18l-3 4H6z"/>',
  camp: '<path d="M12 4l9 15H3zM12 4v3"/><path class="solid" d="M12 12l2.6 7H9.4z"/>',
  balloon: '<circle cx="12" cy="9" r="6.5"/><path d="M8 14.2l2.4 4.8M16 14.2L13.6 19M12 2.5v13"/><path class="solid" d="M10 19h4v3h-4z"/>',
  buoy: '<path d="M12 2v5M9 7h6l2 9H7zM3 19q4.5-3 9 0t9 0"/><circle class="solid" cx="12" cy="3" r="1.4"/>',
  mast: '<path d="M12 5L7 21M12 5l5 16M9.4 13h5.2M8.2 17.5h7.6M7.5 7.5Q5 5 7.5 2.5M16.5 7.5Q19 5 16.5 2.5"/><circle class="solid" cx="12" cy="5" r="1.5"/>',
  home: '<path d="M3 11.5L12 4l9 7.5M6 10v10h12V10"/><path class="solid" d="M10.5 20v-5h3v5z"/>',
};

export const PLOT_COLORS = ['#5ee6d0', '#ffb547', '#c9a0ff', '#ff8fa3', '#8fd3ff', '#d6f36b'];

type FC = GeoJSON.FeatureCollection;
const empty = (): FC => ({ type: 'FeatureCollection', features: [] });
const multiLine = (parts: LngLat[][], props: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'MultiLineString', coordinates: parts },
});

export class StoryMap {
  map: MLMap;
  ready: Promise<void>;
  onPin: (p: LngLat) => void = () => {};
  pinEnabled = false;
  private placeMarkers: maplibregl.Marker[] = [];
  private pin: maplibregl.Marker;
  private truth: maplibregl.Marker;
  private trail: TrailPoint[] = [];

  constructor(container: HTMLElement) {
    this.map = new maplibregl.Map({
      container,
      // Our own copy of OpenFreeMap's dark style, so its layers cannot change underneath the border override below.
      // The tiles, fonts and icons it points to still come from OpenFreeMap.
      style: `${import.meta.env.BASE_URL}map-style.json`,
      center: [-30, 30],
      zoom: 1.5,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.ready = new Promise((resolve) => this.map.once('style.load', () => resolve()));
    this.map.on('style.load', () => this.install());

    const pinEl = document.createElement('div');
    pinEl.className = 'pin';
    pinEl.innerHTML = '<span class="pin-x"></span><span class="m-label">your fix</span>';
    this.pin = new maplibregl.Marker({ element: pinEl, draggable: true, anchor: 'center' });
    this.pin.on('dragend', () => {
      const p = this.pin.getLngLat();
      this.onPin([p.lng, p.lat]);
    });
    const truthEl = document.createElement('div');
    truthEl.className = 'truth';
    truthEl.innerHTML = '<span class="truth-dot"></span><span class="m-label">true position</span>';
    this.truth = new maplibregl.Marker({ element: truthEl, anchor: 'center' });

    this.map.on('click', (e) => {
      if (!this.pinEnabled) return;
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      this.setPin(p);
      this.onPin(p);
    });
  }

  private install() {
    const m = this.map;
    m.setProjection({ type: 'globe' });
    m.setSky({
      'sky-color': '#05070f',
      'horizon-color': '#1b2550',
      'fog-color': '#05070f',
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.9,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
    });
    this.indiaView();
    for (const id of ['night', 'terminator', 'subsolar', 'trail', 'trail-pts', 'plots', 'error']) {
      m.addSource(id, { type: 'geojson', data: empty() });
    }
    m.addLayer({
      id: 'night',
      type: 'fill',
      source: 'night',
      paint: { 'fill-color': '#00000a', 'fill-opacity': 0.42, 'fill-antialias': false },
    });
    m.addLayer({
      id: 'terminator-glow',
      type: 'line',
      source: 'terminator',
      paint: { 'line-color': '#ffcf6b', 'line-width': 12, 'line-opacity': 0.18, 'line-blur': 6 },
    });
    m.addLayer({
      id: 'terminator',
      type: 'line',
      source: 'terminator',
      paint: { 'line-color': '#ffcf6b', 'line-width': 2.2 },
    });
    m.addLayer({
      id: 'trail',
      type: 'line',
      source: 'trail',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffd9a0', 'line-width': 2.2, 'line-opacity': 0.8, 'line-dasharray': [0.6, 2] },
    });
    m.addLayer({
      id: 'trail-pts',
      type: 'circle',
      source: 'trail-pts',
      paint: { 'circle-radius': 3.6, 'circle-color': '#0b0e18', 'circle-stroke-color': '#ffd9a0', 'circle-stroke-width': 1.6 },
    });
    m.addLayer({
      id: 'trail-labels',
      type: 'symbol',
      source: 'trail-pts',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11.5,
        'text-anchor': 'top',
        'text-offset': [0, 0.6],
        'text-optional': true,
      },
      paint: { 'text-color': '#c9cede', 'text-halo-color': '#05070f', 'text-halo-width': 1.6 },
    });
    m.addLayer({
      id: 'plots-glow',
      type: 'line',
      source: 'plots',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 9, 'line-opacity': 0.16, 'line-blur': 4 },
    });
    m.addLayer({
      id: 'plots',
      type: 'line',
      source: 'plots',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2 },
    });
    m.addLayer({
      id: 'subsolar-glow',
      type: 'circle',
      source: 'subsolar',
      paint: { 'circle-radius': 26, 'circle-color': '#ffcf6b', 'circle-opacity': 0.3, 'circle-blur': 0.8 },
    });
    m.addLayer({
      id: 'subsolar',
      type: 'circle',
      source: 'subsolar',
      paint: { 'circle-radius': 6, 'circle-color': '#fff3c4', 'circle-stroke-color': '#ffb547', 'circle-stroke-width': 2.5 },
    });
    m.addLayer({
      id: 'error',
      type: 'line',
      source: 'error',
      paint: { 'line-color': '#ff5a5f', 'line-width': 2.2, 'line-dasharray': [0.4, 2] },
      layout: { 'line-cap': 'round' },
    });
    m.addLayer({
      id: 'error-label',
      type: 'symbol',
      source: 'error',
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 13,
        'text-offset': [0, -1],
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#ffd1d2', 'text-halo-color': '#1a0507', 'text-halo-width': 2 },
    });
  }

  /**
   * Borders the way India recognises them: Jammu and Kashmir and Ladakh whole, with Aksai Chin,
   * and Arunachal Pradesh, all inside India's boundary. No line of control, no line of actual
   * control, nobody else's claim lines. The base map draws those, so its borders are replaced.
   *
   * Zoomed out (below CLOSE) the base map packs a whole tile's borders into one feature, which
   * cannot be hidden in part. So its country borders are switched off altogether and the world's
   * are drawn from Natural Earth, India's view (public/borders-world.json): the same data the
   * base map uses at that distance, minus the lines India does not recognise.
   *
   * Zoomed in, the base map's borders are separate pieces. Those inside a box round South Asia
   * are hidden and replaced with the finer India-view set in src/borders.gen.ts.
   */
  private indiaView() {
    const m = this.map;
    const [w, s, e, n] = BOX;
    const box = { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
    // The disputed north-west: state lines and region names there follow the lines of control too.
    const northWest = { type: 'Polygon', coordinates: [[[71.5, 31.5], [81, 31.5], [81, 38], [71.5, 38], [71.5, 31.5]]] };
    const not = (area: object) => ['!', ['within', area]];
    const narrow = (id: string, extra: unknown) => {
      const was = m.getFilter(id) as unknown;
      m.setFilter(id, (was ? ['all', was, extra] : extra) as unknown as maplibregl.FilterSpecification);
    };
    // Found by what they draw, not by what they are called: every line layer fed by the map's boundary data.
    const layers = m.getStyle().layers;
    const borders = layers.filter((l) => l.type === 'line' && 'source-layer' in l && l['source-layer'] === 'boundary');
    // A state-level layer says so in its filter (admin_level 4); everything else draws country borders.
    const isState = (l: (typeof layers)[number]) => /"admin_level",?\s*\]?,?\s*4\b/.test(JSON.stringify('filter' in l ? l.filter : ''));
    const base = borders.filter((l) => !isState(l));
    const CLOSE = 5;
    for (const l of borders) {
      if (isState(l)) {
        // State lines follow the lines of control too. Far out they cannot be hidden in part, so they wait for CLOSE.
        m.setLayerZoomRange(l.id, Math.max(CLOSE, l.minzoom ?? 0), l.maxzoom ?? 24);
        narrow(l.id, not(northWest));
      } else if ((l.maxzoom ?? 24) <= CLOSE) {
        m.setLayoutProperty(l.id, 'visibility', 'none');
      } else {
        m.setLayerZoomRange(l.id, Math.max(CLOSE, l.minzoom ?? 0), l.maxzoom ?? 24);
        narrow(l.id, not(box));
      }
    }
    // Names of regions that India does not recognise as such, wherever the map labels places.
    const names = ['Gilgit-Baltistan', 'Gilgit Baltistan', 'Azad Kashmir', 'Azad Jammu and Kashmir', 'Aksai Chin', 'Northern Areas', 'South Tibet'];
    const unnamed = ['all', ...['name', 'name_en', 'name:latin'].map((k) => ['!', ['in', ['coalesce', ['get', k], ''], ['literal', names]]])];
    for (const l of layers) if (l.type === 'symbol' && 'source-layer' in l && l['source-layer'] === 'place') narrow(l.id, unnamed);
    if (!base.length) {
      // The map no longer has border layers we recognise. Do not pass that off as fine: say so, and still draw India's boundary.
      console.error('Border override: no country-border layers found in the map style. The base map may be drawing borders this code cannot hide. Check public/map-style.json.');
    }
    const like = base[base.length - 1];
    const after = like ? layers[layers.findIndex((l) => l.id === like.id) + 1]?.id : layers.find((l) => l.type === 'symbol')?.id;
    // Drawn exactly like the base map's own country borders, so the join does not show.
    const paint = {
      'line-color': (like && m.getPaintProperty(like.id, 'line-color')) ?? 'hsl(0,0%,23%)',
      'line-width': (like && m.getPaintProperty(like.id, 'line-width')) ?? ['interpolate', ['exponential', 1.1], ['zoom'], 3, 1, 22, 20],
      'line-blur': (like && m.getPaintProperty(like.id, 'line-blur')) ?? 0.4,
    };
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    m.addSource('borders-world', { type: 'geojson', data: `${import.meta.env.BASE_URL}borders-world.json` });
    m.addLayer({ id: 'borders-world', type: 'line', source: 'borders-world', maxzoom: CLOSE, layout, paint } as maplibregl.LayerSpecification, after);
    m.addSource('india-view', { type: 'geojson', data: INDIA_VIEW });
    m.addLayer({ id: 'india-view', type: 'line', source: 'india-view', minzoom: CLOSE, layout, paint } as maplibregl.LayerSpecification, after);
  }

  private set(id: string, data: GeoJSON.GeoJSON) {
    (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }

  /** Remove everything a chapter put on the map. */
  clear() {
    this.placeMarkers.forEach((m) => m.remove());
    this.placeMarkers = [];
    this.pin.remove();
    this.pin.setDraggable(true);
    this.truth.remove();
    this.set('error', empty());
    this.setPlots([]);
    this.setSun(null);
    this.setTrail([]);
    this.pinEnabled = false;
  }

  // -------------------------------------------------------------- chapter
  async setChapter(ch: Chapter, trail: TrailPoint[] = []) {
    await this.ready;
    this.clear();
    this.setTrail(trail);
    this.pinEnabled = true;
    this.showPlaces(ch.places);
    this.map.flyTo({ center: ch.view.center, zoom: this.fitZoom(ch.view.zoom), duration: 2200, padding: this.padding() });
  }

  /** The way they have come so far: a dotted line through each known point, in order. */
  setTrail(points: TrailPoint[]) {
    this.trail = points;
    const legs = points.slice(1).flatMap((p, i) => splitAntimeridian(greatCircle(points[i].at, p.at, 48)));
    this.set('trail', legs.length ? multiLine(legs) : empty());
    this.set('trail-pts', {
      type: 'FeatureCollection',
      features: points.map((p) => ({ type: 'Feature', properties: { name: p.name ?? '' }, geometry: { type: 'Point', coordinates: p.at } })),
    });
  }

  /** Replace the station / place markers. */
  showPlaces(places: Place[]) {
    this.placeMarkers.forEach((m) => m.remove());
    this.placeMarkers = places.map((p) => {
      const el = document.createElement('div');
      el.className = `place place-${p.kind}`;
      el.innerHTML = '<span class="place-dot"></span><span class="m-label"></span>';
      el.querySelector('.m-label')!.textContent = p.name;
      return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(p.at).addTo(this.map);
    });
  }

  /** Leave room for the logbook (left) and instruments (right / bottom). */
  private padding() {
    return innerWidth < 900
      ? { top: 110, bottom: 70, left: 0, right: 0 } // phones show one panel at a time; leave room for the fix bar and tabs
      : { top: 0, bottom: 0, left: 420, right: 320 };
  }
  private fitZoom(z: number) {
    return innerWidth < 900 ? z - 1 : z;
  }

  // -------------------------------------------------------------- instruments
  setPlots(plots: Plot[]) {
    const features = plots.map((p, i) => {
      const color = PLOT_COLORS[i % PLOT_COLORS.length];
      if (p.kind === 'bearing') {
        const line: LngLat[] = [];
        // Nearly to the far side of the world: a caller can be further off than any one hemisphere.
        for (let km = 0; km <= 19500; km += 100) line.push(destination(p.from, p.deg, km));
        return multiLine(splitAntimeridian(line), { color });
      }
      const ring: LngLat[] = [];
      for (let b = 0; b <= 360; b += 2) ring.push(destination(p.center, b, p.km));
      return multiLine(splitAntimeridian(ring), { color });
    });
    this.set('plots', { type: 'FeatureCollection', features });
  }

  setSun(when: Date | null) {
    if (!when) {
      this.set('night', empty());
      this.set('terminator', empty());
      this.set('subsolar', empty());
      return;
    }
    const poly = darknessPolygon(when, 0);
    this.set('night', { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [poly] } });
    // The polygon's last three points just close it over the pole; the rest is the day/night line.
    this.set('terminator', multiLine([poly.slice(0, -3)]));
    const s = sunPosition(when);
    this.set('subsolar', { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } });
  }

  setPin(p: LngLat | null) {
    if (!p) this.pin.remove();
    else this.pin.setLngLat(p).addTo(this.map);
  }

  // -------------------------------------------------------------- reveal
  reveal(truth: LngLat, guess: LngLat, km: number, what?: { craft?: Craft; name: string }) {
    this.pinEnabled = false;
    this.pin.setDraggable(false);
    // Show what was actually out there: a plane, a boat, a camp on the ice.
    const el = this.truth.getElement();
    el.querySelector('.truth-dot')!.innerHTML = what?.craft ? `<svg viewBox="0 0 24 24" aria-hidden="true">${CRAFT[what.craft]}</svg>` : '';
    el.classList.toggle('has-craft', !!what?.craft);
    el.querySelector('.m-label')!.textContent = what?.name ?? 'true position';
    this.truth.setLngLat(truth).addTo(this.map);
    // The path now reaches where they really were.
    if (this.trail.length) this.setTrail([...this.trail, { at: truth }]);
    this.set('error', multiLine(splitAntimeridian(greatCircle(guess, truth, 48)), { label: `${fmtKm(km)} off` }));
    const mid = greatCircle(guess, truth, 2)[1];
    const span = Math.max(km * 4, 2600);
    this.map.flyTo({
      center: mid,
      zoom: Math.max(1.4, Math.min(6, Math.log2(70450 / span))) - (innerWidth < 900 ? 0.6 : 0),
      duration: 1800,
      padding: this.padding(),
    });
  }

  /** Title-screen drift. Returns a stop function. */
  drift(): () => void {
    let on = true;
    let last = performance.now();
    const tick = (now: number) => {
      if (!on) return;
      if (!this.map.isMoving()) {
        const c = this.map.getCenter();
        this.map.jumpTo({ center: [c.lng + (now - last) * 0.003, c.lat] });
      }
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => (on = false);
  }
}
