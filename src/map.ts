import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
// MapLibre v6 resolves its worker relative to its own module, which Vite's dep
// pre-bundling breaks. Point it at the self-contained worker file explicitly.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  bearing,
  crossings,
  darknessPolygon,
  destination,
  distanceKm,
  fmtKm,
  greatCircle,
  splitAntimeridian,
  sunPosition,
  type LngLat,
} from './geo';
import type { Chapter, Craft, Place } from './story';
import { BOX, INDIA_VIEW } from './borders.gen';
import { GEO_LINES, GEO_NAMES } from './geography';
import { NightLife } from './life';

maplibregl.setWorkerUrl(workerUrl);
// A whole tile set is one file, read a piece at a time.
maplibregl.addProtocol('pmtiles', new Protocol({ metadata: true }).tile);

export type Plot =
  | { id: string; kind: 'bearing'; label: string; fromId: string; from: LngLat; deg: number; /** A rough bearing: how many degrees either side. */ spread?: number }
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
/** The colour of the lines shown after a miss. */
const WORKING = '#fff3c4';
const multiLine = (parts: LngLat[][], props: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'MultiLineString', coordinates: parts },
});

/**
 * The map's own layers are built from flat-map tiles, which stop at about 85 degrees. A line that
 * goes nearer a pole is dragged down onto that circle and comes out as a false loop. So anything
 * past CAP is kept out of those layers and drawn here instead, straight onto the screen.
 */
const CAP = 84.6;
const polar = (p: LngLat) => Math.abs(p[1]) > CAP;
/** The stretches of a line the map can draw itself. */
function below(line: LngLat[]): LngLat[][] {
  const out: LngLat[][] = [];
  let run: LngLat[] = [];
  for (const p of line) {
    if (!polar(p)) run.push(p);
    else if (run.length) (out.push(run), (run = []));
  }
  if (run.length) out.push(run);
  return out.filter((r) => r.length > 1);
}
/** The stretches it cannot, each with the point either side so that the joins meet. */
function above(line: LngLat[]): LngLat[][] {
  const out: LngLat[][] = [];
  let run: LngLat[] | null = null;
  line.forEach((p, i) => {
    if (polar(p)) {
      if (!run) run = i > 0 ? [line[i - 1]] : [];
      run.push(p);
    } else if (run) {
      run.push(p);
      out.push(run);
      run = null;
    }
  });
  if (run) out.push(run);
  return out;
}
interface PolarLine {
  pts: LngLat[];
  color: string;
  style: 'plot' | 'edge' | 'working' | 'trail' | 'error' | 'ruler' | 'grid';
}

/** Roughly where the Arctic pack ice ends in June, as [longitude, latitude] round the pole. */
const ICE_EDGE: LngLat[] = [[0, 80.2], [15, 80.6], [30, 80.0], [45, 79.6], [60, 79.4], [75, 79.2], [90, 78.6], [105, 78.0], [120, 77.0], [135, 76.0], [150, 74.6], [165, 73.2], [180, 72.2], [-165, 71.8], [-150, 72.0], [-135, 72.4], [-120, 73.6], [-105, 75.4], [-90, 77.4], [-75, 79.0], [-60, 81.0], [-45, 82.2], [-30, 81.2], [-20, 79.0], [-10, 79.4]];
const ICE: LngLat[] = ICE_EDGE.flatMap((p, i) => {
  const q = ICE_EDGE[(i + 1) % ICE_EDGE.length];
  const d = ((q[0] - p[0] + 540) % 360) - 180;
  // Three steps between each pair, with a small wobble so the edge is not a polygon.
  return [0, 1, 2].map((k): LngLat => [p[0] + (d * k) / 3, p[1] + ((q[1] - p[1]) * k) / 3 + (k === 1 ? 0.35 : k === 2 ? -0.25 : 0)]);
});

/** The player has asked their device for less movement. */
const STILL = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class StoryMap {
  map: MLMap;
  ready: Promise<void>;
  onPin: (p: LngLat) => void = () => {};
  pinEnabled = false;
  private placeMarkers: maplibregl.Marker[] = [];
  private placeIds: string[] = [];
  /** Cyclones on the chart, and the loop that turns them. */
  private cyclones: { at: LngLat; km: number }[] = [];
  private turning = 0;
  private lightning = false;
  /** The craft gliding in to where it really was. */
  private arriving = 0;
  private pin: maplibregl.Marker;
  private truth: maplibregl.Marker;
  private trail: TrailPoint[] = [];
  /** What has to be drawn by hand near the poles, by what put it there. */
  private polarLines: Record<string, PolarLine[]> = {};
  private polarDots: TrailPoint[] = [];
  private polarNote: { at: LngLat; text: string } | null = null;
  private ice = false;
  /** Where plotted lines cross each other and the day / night line. */
  private crossed: LngLat[] = [];
  private curves: LngLat[][] = [];
  private sunLine: LngLat[] = [];
  /** Measuring: the clicked points, and what to do with a finished measurement. */
  rulerOn = false;
  private ruler: LngLat[] = [];
  onRuler: (r: { km: number; deg: number } | null) => void = () => {};
  private gridOn = false;
  private goers: maplibregl.Marker[] = [];
  private overlay: SVGSVGElement;
  private life: NightLife | null = null;
  /** Ripples on the map while someone is on the air, and when each stops. */
  private airTimers = new Map<HTMLElement, number>();
  private airSpots: maplibregl.Marker[] = [];
  /** On the air before the chart had put its markers out: picked up when it does. */
  private pendingAir = new Map<string, { dir: 'out' | 'in'; until: number }>();
  /** The caller's reach: drawn as it is now, and eased towards where the clock says it should be. */
  private reachNow = 0;
  private reaching = 0;

  constructor(container: HTMLElement) {
    this.map = new maplibregl.Map({
      container,
      // Our own copy of OpenFreeMap's dark style, so its layers cannot change underneath the border override below.
      // The tiles, fonts and icons it points to are our own copy too, in an R2 bucket (see tools/map/README.md).
      style: `${import.meta.env.BASE_URL}map-style.json`,
      center: [-30, 30],
      zoom: 1.5,
      // The tiles stop at zoom 6 and are enlarged past it; much closer than this there is nothing more to see.
      maxZoom: 8,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.restBetween();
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

    this.overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.overlay.setAttribute('class', 'polar-overlay');
    this.overlay.setAttribute('aria-hidden', 'true');
    this.map.getCanvasContainer().appendChild(this.overlay);
    this.map.on('render', () => this.drawPolar());

    this.map.on('click', (e) => {
      this.markAt([e.lngLat.lng, e.lngLat.lat]);
    });
  }
  /** Until when the globe is drawn as fast as the screen allows. */
  private awakeUntil = performance.now() + 4000;
  private drifting = false;
  private wake(ms = 700) {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms);
  }
  /**
   * There is always something crossing the background, and each time it moves the map works out where every
   * label goes again, redrawing the whole globe at full speed while it does. Left alone that never ends: a
   * hundred redraws a second with nobody there. So when only the background is moving, redraws are spaced
   * out; a touch, a turn of the globe or anything new on the chart has it back at full speed at once.
   */
  private restBetween() {
    const m = this.map;
    const redraw = m.triggerRepaint.bind(m);
    let last = 0;
    let timer = 0;
    const go = () => {
      clearTimeout(timer);
      timer = 0;
      last = performance.now();
      redraw();
    };
    m.triggerRepaint = () => {
      const now = performance.now();
      const gap = now < this.awakeUntil || m.isMoving() ? 0 : this.drifting ? 33 : document.body.dataset.phase === 'live' ? 66 : 125;
      if (now - last >= gap) go();
      else timer ||= window.setTimeout(go, gap - (now - last));
    };
    m.on('move', () => this.drifting || this.wake());
    const box = m.getCanvasContainer();
    for (const t of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) box.addEventListener(t, () => this.wake(), { capture: true, passive: true });
    box.addEventListener('pointermove', (e) => e.buttons && this.wake(), { capture: true, passive: true });
  }
  /** Put the mark here, or on the crossing it is close to. */
  markAt(at: LngLat) {
    const p = this.snap(at);
    if (this.rulerOn) return this.measure(p);
    if (!this.pinEnabled) return;
    this.setPin(p);
    this.onPin(p);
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
    this.atlas();
    for (const id of ['grid', 'dusk', 'night', 'terminator', 'subsolar', 'weather', 'arms', 'flash', 'winds', 'trail', 'trail-pts', 'plots', 'working', 'cross', 'ruler', 'error']) {
      m.addSource(id, { type: 'geojson', data: empty() });
    }
    // The dark half of the world, always there and only just: the way an airline's live map shows it.
    m.addLayer({
      id: 'dusk',
      type: 'fill',
      source: 'dusk',
      paint: { 'fill-color': '#00000a', 'fill-opacity': 0.085, 'fill-antialias': false },
    });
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
      id: 'weather',
      type: 'fill',
      source: 'weather',
      paint: { 'fill-color': '#9fb4d8', 'fill-opacity': ['get', 'opacity'] },
    });
    // A cyclone's arms, turning, and the lightning inside it.
    m.addLayer({
      id: 'arms',
      type: 'line',
      source: 'arms',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#c9d6f0', 'line-width': 2.2, 'line-opacity': 0.2, 'line-blur': 2.5 },
    });
    m.addLayer({
      id: 'flash',
      type: 'fill',
      source: 'flash',
      paint: { 'fill-color': '#e6ecff', 'fill-opacity': 0, 'fill-opacity-transition': { duration: 70, delay: 0 } },
    });
    m.addLayer({
      id: 'weather-label',
      type: 'symbol',
      source: 'weather',
      filter: ['has', 'name'],
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12.5, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase', 'text-allow-overlap': true },
      paint: { 'text-color': '#dfe8fa', 'text-halo-color': '#05070f', 'text-halo-width': 1.6 },
    });
    // The rest of the night: cloud, and the lights of aircraft and ships going about their business (see life.ts).
    m.addSource('clouds', { type: 'geojson', data: empty() });
    m.addSource('traffic', { type: 'geojson', data: empty() });
    m.addSource('contrails', { type: 'geojson', data: empty(), lineMetrics: true });
    m.addLayer(
      {
        id: 'clouds',
        type: 'circle',
        source: 'clouds',
        // Faded out by then (see the opacity): not drawn at all after that.
        maxzoom: 4.5,
        paint: {
          'circle-color': '#c9d4ec',
          // Weather seen from far off: close in, a puff is only a grey smudge, so it fades away.
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 3, ['get', 'o'], 4.5, 0],
          'circle-blur': 1,
          'circle-pitch-alignment': 'map',
          'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, ['*', ['get', 'r'], 1], 8, ['*', ['get', 'r'], 256]],
        },
      },
      'terminator-glow',
    );
    m.addLayer({
      id: 'contrails',
      type: 'line',
      source: 'contrails',
      layout: { 'line-cap': 'round' },
      paint: {
        'line-width': 1.2,
        'line-opacity': ['*', ['get', 'o'], 0.9],
        'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(255,236,200,0)', 1, 'rgba(255,236,200,0.38)'],
      },
    });
    m.addLayer({
      id: 'traffic',
      type: 'circle',
      source: 'traffic',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'ship'], 1], 1.5, 1.8],
        'circle-color': ['case', ['==', ['get', 'ship'], 1], '#9fd8ff', '#fff1d6'],
        'circle-opacity': ['get', 'o'],
        'circle-pitch-alignment': 'map',
      },
    });
    // How far the caller could have got by now: it widens as the clock runs.
    m.addSource('reach', { type: 'geojson', data: empty() });
    m.addLayer({
      id: 'reach-glow',
      type: 'line',
      source: 'reach',
      paint: { 'line-color': '#ffb547', 'line-width': 10, 'line-opacity': 0.08, 'line-blur': 5 },
    });
    m.addLayer({
      id: 'reach',
      type: 'line',
      source: 'reach',
      paint: { 'line-color': '#ffb547', 'line-width': 1.4, 'line-opacity': 0.6, 'line-dasharray': [2, 3] },
    });
    m.addLayer({
      id: 'reach-label',
      type: 'symbol',
      source: 'reach',
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 520, 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-letter-spacing': 0.06, 'text-offset': [0, -0.8] },
      paint: { 'text-color': '#ffd59a', 'text-halo-color': '#05070f', 'text-halo-width': 1.5 },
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
      id: 'grid',
      type: 'line',
      source: 'grid',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#8fa3c8', 'line-width': 0.7, 'line-opacity': 0.3 },
    });
    m.addLayer({
      id: 'grid-names',
      type: 'symbol',
      source: 'grid',
      layout: { visibility: 'none', 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5 },
      paint: { 'text-color': '#9fb0d0', 'text-halo-color': '#05070f', 'text-halo-width': 1.4 },
    });
    m.addLayer({
      id: 'winds',
      type: 'line',
      source: 'winds',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#9fb4d8', 'line-width': 1.4, 'line-opacity': 0.5, 'line-dasharray': [4, 3] },
    });
    m.addLayer({
      id: 'winds-names',
      type: 'symbol',
      source: 'winds',
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 260, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-letter-spacing': 0.1, 'text-keep-upright': false },
      paint: { 'text-color': '#c4d2ec', 'text-halo-color': '#05070f', 'text-halo-width': 1.5 },
    });
    const whole = ['!=', ['get', 'edge'], true] as maplibregl.FilterSpecification;
    m.addLayer({
      id: 'plots-glow',
      type: 'line',
      source: 'plots',
      filter: whole,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 9, 'line-opacity': 0.16, 'line-blur': 4 },
    });
    m.addLayer({
      id: 'plots',
      type: 'line',
      source: 'plots',
      filter: whole,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2 },
    });
    // The two edges of a rough bearing: the caller is somewhere between them.
    m.addLayer({
      id: 'plots-edge',
      type: 'line',
      source: 'plots',
      filter: ['==', ['get', 'edge'], true],
      paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.75, 'line-dasharray': [2, 3] },
    });
    // After a miss: the lines the clues really gave, over the player's own.
    for (const edge of [true, false])
      m.addLayer({
        id: edge ? 'working-edge' : 'working',
        type: 'line',
        source: 'working',
        filter: edge ? ['==', ['get', 'edge'], true] : whole,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': WORKING, 'line-width': edge ? 1 : 2.4, 'line-opacity': edge ? 0.5 : 0.95, 'line-dasharray': [3, 2.5] },
      });
    m.addLayer({
      id: 'ruler',
      type: 'line',
      source: 'ruler',
      paint: { 'line-color': '#ffffff', 'line-width': 1.6, 'line-dasharray': [2, 2] },
    });
    m.addLayer({
      id: 'ruler-ends',
      type: 'circle',
      source: 'ruler',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 4, 'circle-color': '#ffffff', 'circle-stroke-color': '#05070f', 'circle-stroke-width': 1.5 },
    });
    m.addLayer({
      id: 'cross',
      type: 'circle',
      source: 'cross',
      paint: { 'circle-radius': 4.5, 'circle-color': '#05070f', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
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
    this.life?.stop();
    this.life = new NightLife(m, STILL);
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

  /** Names of seas, oceans and landmarks, and the great lines of latitude. See geography.ts. */
  private atlas() {
    const m = this.map;
    // Above the map's own labels: where two names would collide the later layer wins, and a sea a caller
    // has just named matters more than one more town.
    const under = undefined;
    m.addSource('geo-lines', { type: 'geojson', data: GEO_LINES });
    m.addSource('geo-names', { type: 'geojson', data: GEO_NAMES });
    m.addLayer({ id: 'geo-lines', type: 'line', source: 'geo-lines', paint: { 'line-color': '#8fa3c8', 'line-width': 1, 'line-opacity': 0.34, 'line-dasharray': [3, 5] } }, under);
    m.addLayer(
      {
        id: 'geo-line-names',
        type: 'symbol',
        source: 'geo-lines',
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-letter-spacing': 0.14, 'text-transform': 'uppercase', 'text-offset': [0, -0.8] },
        paint: { 'text-color': '#8fa3c8', 'text-opacity': 0.75, 'text-halo-color': '#05070f', 'text-halo-width': 1.4 },
      },
      under,
    );
    m.addLayer(
      {
        id: 'geo-names',
        type: 'symbol',
        source: 'geo-names',
        // Oceans from the start; seas and deserts a little closer in; small features closer still.
        filter: ['>=', ['zoom'], ['match', ['get', 'size'], 3, 0, 2, 1.6, 2.6]],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['match', ['get', 'size'], 3, 13.5, 2, 11.5, 10.5],
          'text-letter-spacing': ['match', ['get', 'size'], 3, 0.28, 2, 0.16, 0.08],
          'text-transform': 'uppercase',
          'text-max-width': 7,
          'text-padding': 6,
        },
        paint: { 'text-color': '#7f9cc4', 'text-opacity': 0.85, 'text-halo-color': '#05070f', 'text-halo-width': 1.4 },
      },
      under,
    );
  }

  private set(id: string, data: GeoJSON.GeoJSON) {
    // The turning of a cyclone and the slow growth of a caller's reach are background too.
    if (!['arms', 'flash', 'reach', 'reach-name'].includes(id)) this.wake();
    (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }

  /** Remove everything a chapter put on the map. */
  clear() {
    // A chapter's first line can start before its markers are out: that is still to be shown.
    this.offAir(true);
    this.setReach(null);
    this.placeMarkers.forEach((m) => m.remove());
    this.placeMarkers = [];
    this.pin.remove();
    this.pin.setDraggable(true);
    this.truth.remove();
    this.set('error', empty());
    this.polarLines.error = [];
    this.polarNote = null;
    this.showWorking(null);
    this.setPlots([]);
    this.setSun(null);
    this.setTrail([]);
    this.setWeather([]);
    this.setWinds([]);
    this.setIce(false);
    this.setRuler(false);
    cancelAnimationFrame(this.arriving);
    if (this.gridOn) this.setGrid(false);
    this.recall();
    this.pinEnabled = false;
  }

  // -------------------------------------------------------------- chapter
  async setChapter(ch: Chapter, trail: TrailPoint[] = []) {
    await this.ready;
    this.clear();
    this.setTrail(trail);
    this.setWeather(ch.weather ?? [], (ch.scene ?? '') === 'storm');
    this.setWinds(ch.winds ?? []);
    this.pinEnabled = true;
    this.showPlaces(ch.places);
    this.map.flyTo({ center: ch.view.center, zoom: this.fitZoom(ch.view.zoom), duration: 2200, padding: this.padding() });
  }

  /** Storms a chapter talks about: soft rings that thicken towards the middle, with a name. */
  /**
   * The dark half of the world at a moment, drawn softly in three steps of twilight. Always on,
   * and never exact: the sun clock's day / night line is the instrument, this is only the weather.
   */
  setAmbient(when: Date | null) {
    this.set('dusk', {
      type: 'FeatureCollection',
      features: when ? [0, -6, -12].map((alt) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [darknessPolygon(when, alt)] } })) : [],
    });
  }

  /**
   * Someone is on the air for `secs`: rings go out from a station while it speaks ('out'), or come in
   * to the stations picking up the caller, whose position is the puzzle and so cannot be shown ('in').
   */
  onAir(placeIds: string[], dir: 'out' | 'in', secs: number) {
    for (const id of placeIds) {
      const el = this.placeMarkers[this.placeIds.indexOf(id)]?.getElement();
      if (el) this.air(el, dir, secs);
      else this.pendingAir.set(id, { dir, until: performance.now() + secs * 1000 });
    }
  }
  /** Rings going out from a point on the map: the caller, once the chart shows where they really were. */
  airAt(at: LngLat, secs: number) {
    const el = document.createElement('div');
    el.className = 'air-spot';
    el.innerHTML = '<span class="air"><i></i><i></i><i></i></span>';
    const spot = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(at).addTo(this.map);
    this.airSpots.push(spot);
    this.air(el, 'out', secs, () => {
      spot.remove();
      this.airSpots = this.airSpots.filter((s) => s !== spot);
    });
  }
  private air(el: HTMLElement, dir: 'out' | 'in', secs: number, done?: () => void) {
    clearTimeout(this.airTimers.get(el));
    el.classList.remove('air-out', 'air-in');
    el.classList.add(`air-${dir}`);
    this.airTimers.set(
      el,
      window.setTimeout(() => {
        el.classList.remove('air-out', 'air-in');
        this.airTimers.delete(el);
        done?.();
      }, Math.max(1.5, secs) * 1000),
    );
  }
  /** Everyone off the air at once: the line was cut short. */
  offAir(keepPending = false) {
    if (!keepPending) this.pendingAir.clear();
    for (const [el, t] of this.airTimers) {
      clearTimeout(t);
      el.classList.remove('air-out', 'air-in');
    }
    this.airTimers.clear();
    this.airSpots.forEach((s) => s.remove());
    this.airSpots = [];
  }

  /**
   * How far the caller could have got from where they were last known: a ring that widens as their
   * clock runs. It is an outer edge, never the answer, so it says nothing the clues do not.
   */
  setReach(r: { from: LngLat; km: number; label: string } | null) {
    cancelAnimationFrame(this.reaching);
    if (!r) {
      this.reachNow = 0;
      this.set('reach', empty());
      return;
    }
    const draw = (km: number) => {
      const ring: LngLat[] = [];
      for (let d = 0; d <= 360; d += 2) ring.push(destination(r.from, d, km));
      this.set('reach', { type: 'FeatureCollection', features: splitAntimeridian(ring).map((part) => ({ type: 'Feature' as const, properties: { label: r.label }, geometry: { type: 'LineString' as const, coordinates: part } })) });
    };
    // The clock ticks every second, but the ring grows by a pixel in several: leave it until there is something to see.
    const px = Math.abs(r.km - this.reachNow) / (40075 / (512 * 2 ** this.map.getZoom()));
    if (this.reachNow && px < 0.4) return;
    // A step too small to notice is taken at once; a real jump is eased.
    if (!this.reachNow || STILL || px < 2) {
      this.reachNow = r.km;
      return draw(r.km);
    }
    const from = this.reachNow;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      this.reachNow = from + (r.km - from) * t;
      draw(this.reachNow);
      if (t < 1) this.reaching = requestAnimationFrame(step);
    };
    this.reaching = requestAnimationFrame(step);
  }

  /** The marker of whoever is speaking gives off a ring. */
  pulse(placeId: string) {
    const el = this.placeMarkers[this.placeIds.indexOf(placeId)]?.getElement();
    if (!el) return;
    el.classList.remove('talking');
    void el.offsetWidth;
    el.classList.add('talking');
  }

  /** Turn the cyclones: three trailing arms each, and now and then a flash inside the one overhead. */
  private spin() {
    cancelAnimationFrame(this.turning);
    this.set('arms', empty());
    this.set('flash', empty());
    if (!this.cyclones.length) return;
    const arms = (turn: number) => ({
      type: 'FeatureCollection' as const,
      features: this.cyclones.flatMap((c) =>
        [0, 120, 240].map((k) => ({
          type: 'Feature' as const,
          properties: {},
          // Tighter towards the eye, trailing behind the turn. North of the Equator a cyclone turns anticlockwise.
          geometry: { type: 'LineString' as const, coordinates: Array.from({ length: 22 }, (_, i) => destination(c.at, k - turn * (c.at[1] >= 0 ? 1 : -1) + i * 11, c.km * (0.14 + i * 0.038))) },
        })),
      ),
    });
    this.set('arms', arms(0));
    if (STILL) return;
    let last = 0;
    let dark = 0;
    const step = (now: number) => {
      this.turning = requestAnimationFrame(step);
      // Twelve frames a second is plenty for something this slow.
      if (now - last < 80) return;
      last = now;
      this.set('arms', arms(now / 110));
      if (!this.lightning || now < dark) return;
      // A flash somewhere inside the storm, then dark for a while.
      const c = this.cyclones[0];
      const at = destination(c.at, Math.random() * 360, c.km * (0.15 + Math.random() * 0.5));
      this.set('flash', { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [Array.from({ length: 25 }, (_, i) => destination(at, i * 15, c.km * 0.28))] } });
      this.map.setPaintProperty('flash', 'fill-opacity', 0.16);
      window.setTimeout(() => this.map.getLayer('flash') && this.map.setPaintProperty('flash', 'fill-opacity', 0), 110);
      dark = now + 900 + Math.random() * 2600;
    };
    this.turning = requestAnimationFrame(step);
  }

  setWeather(storms: { at: LngLat; km: number; name: string }[], lightning = false) {
    this.cyclones = storms.filter((s) => /^cyclone/i.test(s.name));
    this.lightning = lightning;
    this.spin();
    const disc = (at: LngLat, km: number): LngLat[] => Array.from({ length: 49 }, (_, i) => destination(at, i * 7.5, km));
    this.set('weather', {
      type: 'FeatureCollection',
      features: storms.flatMap((s) => [
        ...[1, 0.72, 0.46, 0.22].map((f) => ({ type: 'Feature' as const, properties: { opacity: 0.075 }, geometry: { type: 'Polygon' as const, coordinates: [disc(s.at, s.km * f)] } })),
        { type: 'Feature' as const, properties: { name: s.name, opacity: 0 }, geometry: { type: 'Polygon' as const, coordinates: [disc(s.at, s.km * 0.2)] } },
      ]),
    });
  }

  /** The way they have come so far: a dotted line through each known point, in order. */
  setTrail(points: TrailPoint[]) {
    this.trail = points;
    const whole = points.slice(1).map((p, i) => greatCircle(points[i].at, p.at, 48));
    const legs = whole.flatMap((l) => splitAntimeridian(l).flatMap(below));
    this.set('trail', legs.length ? multiLine(legs) : empty());
    this.set('trail-pts', {
      type: 'FeatureCollection',
      features: points.filter((p) => !polar(p.at)).map((p) => ({ type: 'Feature', properties: { name: p.name ?? '' }, geometry: { type: 'Point', coordinates: p.at } })),
    });
    this.polarLines.trail = whole.flatMap((l) => above(l).map((pts) => ({ pts, color: '', style: 'trail' as const })));
    this.polarDots = points.filter((p) => polar(p.at));
    this.drawPolar();
  }

  /** Replace the station / place markers. */
  showPlaces(places: Place[]) {
    this.placeMarkers.forEach((m) => m.remove());
    this.placeIds = places.map((p) => p.id);
    this.placeMarkers = places.map((p) => {
      const el = document.createElement('div');
      el.className = `place place-${p.kind}`;
      el.dataset.place = p.id;
      el.innerHTML = '<span class="air"><i></i><i></i><i></i></span><span class="place-dot"></span><span class="m-label"></span><span class="grip-ring" title="Stretch a ring"></span>';
      el.querySelector('.m-label')!.textContent = p.name;
      return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(p.at).addTo(this.map);
    });
    const now = performance.now();
    for (const [id, a] of this.pendingAir) {
      const el = this.placeMarkers[this.placeIds.indexOf(id)]?.getElement();
      if (el && a.until > now) this.air(el, a.dir, (a.until - now) / 1000);
    }
    this.pendingAir.clear();
  }

  /** Leave room for the logbook (left) and instruments (right / bottom). */
  private padding() {
    return innerWidth < 900
      ? { top: 110, bottom: 70, left: 0, right: 0 } // phones show one panel at a time; leave room for the fix bar and tabs
      : { top: 0, bottom: 0, left: 420, right: document.body.classList.contains('hands') ? 0 : 320 };
  }
  private fitZoom(z: number) {
    return innerWidth < 900 ? z - 1 : z;
  }

  // -------------------------------------------------------------- instruments
  setPlots(plots: Plot[]) {
    const high: PolarLine[] = [];
    const curves: LngLat[][] = [];
    const features = plots.map((p, i) => {
      const color = PLOT_COLORS[i % PLOT_COLORS.length];
      if (p.kind === 'bearing') {
        const line: LngLat[] = [];
        // Nearly to the far side of the world: a caller can be further off than any one hemisphere.
        for (let km = 0; km <= 19500; km += 100) line.push(destination(p.from, p.deg, km));
        high.push(...above(line).map((pts) => ({ pts, color, style: 'plot' as const })));
        curves.push(line.slice(1));
        const parts = [multiLine(splitAntimeridian(line).flatMap(below), { color })];
        // A rough bearing is a wedge: the same line swung each way by its margin.
        for (const side of p.spread ? [-p.spread, p.spread] : []) {
          const edge: LngLat[] = [];
          for (let km = 0; km <= 19500; km += 100) edge.push(destination(p.from, p.deg + side, km));
          high.push(...above(edge).map((pts) => ({ pts, color, style: 'edge' as const })));
          parts.push(multiLine(splitAntimeridian(edge).flatMap(below), { color, edge: true }));
        }
        return parts;
      }
      const ring: LngLat[] = [];
      for (let b = 0; b <= 360; b += 1) ring.push(destination(p.center, b, p.km));
      high.push(...above(ring).map((pts) => ({ pts, color, style: 'plot' as const })));
      curves.push(ring);
      return [multiLine(splitAntimeridian(ring).flatMap(below), { color })];
    });
    this.set('plots', { type: 'FeatureCollection', features: features.flat() });
    this.polarLines.plots = high;
    this.curves = curves;
    this.cross();
  }

  /** The lines the clues really gave, drawn over the player's, which fade back. Null takes them away. */
  showWorking(lines: Plot[] | null) {
    const far = (p: Plot, side = 0): LngLat[] => {
      const line: LngLat[] = [];
      if (p.kind === 'bearing') for (let km = 0; km <= 19500; km += 100) line.push(destination(p.from, p.deg + side, km));
      else for (let b = 0; b <= 360; b += 1) line.push(destination(p.center, b, p.km));
      return line;
    };
    const drawn = (lines ?? []).flatMap((p) => [{ pts: far(p), edge: false }, ...(p.kind === 'bearing' && p.spread ? [-p.spread, p.spread].map((s) => ({ pts: far(p, s), edge: true })) : [])]);
    this.set('working', { type: 'FeatureCollection', features: drawn.map((l) => multiLine(splitAntimeridian(l.pts).flatMap(below), l.edge ? { edge: true } : {})) });
    this.polarLines.working = drawn.flatMap((l) => above(l.pts).map((pts) => ({ pts, color: WORKING, style: l.edge ? ('edge' as const) : ('working' as const) })));
    if (this.map.getLayer('plots')) this.map.setPaintProperty('plots', 'line-opacity', lines?.length ? 0.45 : 1);
    this.drawPolar();
  }

  /** Mark every place where two plotted lines, or a line and the day / night line, cross. */
  private cross() {
    const all = this.sunLine.length ? [...this.curves, this.sunLine] : this.curves;
    const found: LngLat[] = [];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++)
        for (const x of crossings(all[i], all[j])) if (!found.some((f) => distanceKm(f, x) < 25)) found.push(x);
    this.crossed = found;
    this.set('cross', { type: 'FeatureCollection', features: found.filter((x) => !polar(x)).map((x) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: x } })) });
    this.drawPolar();
  }

  /** A click close to a crossing means the crossing. */
  private snap(p: LngLat): LngLat {
    const at = this.map.project(p);
    let best: LngLat = p;
    let near = 14;
    for (const x of this.crossed) {
      const s = this.map.project(x);
      // Round the back of the globe it still has a place on the screen: make sure that place leads back to it.
      const back = this.map.unproject(s);
      if (distanceKm([back.lng, back.lat], x) > 60) continue;
      const d = Math.hypot(s.x - at.x, s.y - at.y);
      if (d < near) [near, best] = [d, x];
    }
    return best;
  }

  // -------------------------------------------------------------- ruler, grid, ice, winds
  setRuler(on: boolean) {
    this.rulerOn = on;
    this.ruler = [];
    this.set('ruler', empty());
    this.polarLines.ruler = [];
    this.onRuler(null);
    this.map.getCanvas().style.cursor = on ? 'cell' : '';
    this.drawPolar();
  }
  private measure(p: LngLat) {
    if (this.ruler.length >= 2) this.ruler = [];
    this.ruler.push(p);
    const [a, b] = this.ruler;
    const line = b ? greatCircle(a, b, 64) : [];
    this.set('ruler', {
      type: 'FeatureCollection',
      features: [
        ...this.ruler.filter((x) => !polar(x)).map((x) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: x } })),
        ...(b ? [multiLine(splitAntimeridian(line).flatMap(below))] : []),
      ],
    });
    this.polarLines.ruler = above(line).map((pts) => ({ pts, color: '', style: 'ruler' as const }));
    this.onRuler(b ? { km: distanceKm(a, b), deg: bearing(a, b) } : null);
    this.drawPolar();
  }

  /** Lines of latitude and longitude every ten degrees, with their numbers. */
  setGrid(on: boolean) {
    this.gridOn = on;
    if (on && !(this.map.getSource('grid') as GeoJSONSource & { _made?: boolean })._made) {
      const f: GeoJSON.Feature[] = [];
      for (let lat = -80; lat <= 80; lat += 10)
        for (const from of [-180, -90, 0, 90])
          f.push({ type: 'Feature', properties: { name: lat ? `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}` : '0°' }, geometry: { type: 'LineString', coordinates: Array.from({ length: 19 }, (_, i) => [from + i * 5, lat]) } });
      for (let lng = -180; lng < 180; lng += 10)
        for (const [s, n] of [[-84, 0], [0, 84]])
          f.push({ type: 'Feature', properties: { name: lng ? `${Math.abs(lng)}°${lng > 0 ? 'E' : 'W'}` : '0°' }, geometry: { type: 'LineString', coordinates: Array.from({ length: 15 }, (_, i) => [lng, s + (i * (n - s)) / 14]) } });
      this.set('grid', { type: 'FeatureCollection', features: f });
      (this.map.getSource('grid') as GeoJSONSource & { _made?: boolean })._made = true;
    }
    for (const id of ['grid', 'grid-names']) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    // Past the cap the map cannot draw: the last two parallels and the meridians' ends, north and south.
    const ends: PolarLine[] = [];
    if (on)
      for (const sign of [1, -1]) {
        for (const lat of [86, 88]) ends.push({ pts: Array.from({ length: 73 }, (_, i): LngLat => [-180 + i * 5, lat * sign]), color: '', style: 'grid' });
        for (let lng = -180; lng < 180; lng += 30) ends.push({ pts: [[lng, 84 * sign], [lng, 86 * sign], [lng, 88 * sign], [lng, 89.6 * sign]], color: '', style: 'grid' });
      }
    this.polarLines.grid = ends;
    this.drawPolar();
  }
  setIce(on: boolean) {
    this.ice = on;
    this.drawPolar();
  }
  setWinds(winds: { from: LngLat; to: LngLat; name: string }[]) {
    this.set('winds', {
      type: 'FeatureCollection',
      features: winds.map((w) => ({ type: 'Feature' as const, properties: { name: `${w.name}  →` }, geometry: { type: 'LineString' as const, coordinates: greatCircle(w.from, w.to, 48) } })),
    });
  }

  /** Send a craft along a route: the rescue going out to the mark, or someone flying on. */
  send(craft: Craft, route: LngLat[], ms = 5200, alongside = false) {
    // One at a time, unless this one is setting out alongside the others.
    if (!alongside) this.recall();
    const el = document.createElement('div');
    el.className = 'goer';
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${CRAFT[craft]}</svg>`;
    const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(route[0]).addTo(this.map);
    this.goers.push(marker);
    const path = route.slice(1).flatMap((p, i) => greatCircle(route[i], p, 60));
    if (STILL || !path.length) return void marker.setLngLat(path.at(-1) ?? route[0]);
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - t0) / ms));
      // Ease out: quick away, slow to arrive.
      const k = 1 - (1 - t) ** 2;
      marker.setLngLat(path[Math.min(path.length - 1, Math.floor(k * (path.length - 1)))]);
      if (t < 1 && this.goers.includes(marker)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /** Take every moving craft off the map. */
  private recall() {
    this.goers.forEach((m) => m.remove());
    this.goers = [];
  }

  /** Draw by hand whatever lies too near a pole for the map's own layers. Runs on every frame the map paints. */
  private drawPolar() {
    const lines = Object.values(this.polarLines).flat();
    const dots = this.crossed.filter(polar);
    const ends = this.ruler.filter(polar);
    if (!lines.length && !this.polarDots.length && !this.polarNote && !this.ice && !dots.length && !ends.length) {
      if (this.overlay.childElementCount) this.overlay.replaceChildren();
      return;
    }
    const m = this.map;
    // On screen and on the near side of the globe: a point on the far side reads back as somewhere else.
    const see = (p: LngLat): [number, number] | null => {
      const s = m.project(p);
      const back = m.unproject(s);
      const dLng = Math.abs(((back.lng - p[0] + 540) % 360) - 180) * Math.cos((p[1] * Math.PI) / 180);
      return Math.abs(back.lat - p[1]) < 0.4 && dLng < 0.4 ? [s.x, s.y] : null;
    };
    const path = (pts: LngLat[]) => {
      let d = '';
      let pen = false;
      for (const p of pts) {
        const s = see(p);
        if (!s) pen = false;
        else (d += `${pen ? 'L' : 'M'}${s[0].toFixed(1)} ${s[1].toFixed(1)}`), (pen = true);
      }
      return d;
    };
    let svg = '';
    if (this.ice) {
      const seen = ICE.map(see);
      // The whole edge in view: fill it. Otherwise only the part of the edge that can be seen.
      if (seen.every(Boolean)) svg += `<path class="ice" d="M${seen.map((q) => `${q![0].toFixed(1)} ${q![1].toFixed(1)}`).join('L')}Z"/>`;
      else svg += `<path class="ice-edge" d="${path([...ICE, ICE[0]])}"/>`;
      const tag = see([118, 81.5]);
      if (tag) svg += `<text x="${tag[0].toFixed(1)}" y="${tag[1].toFixed(1)}" class="ice-name">SEA ICE</text>`;
    }
    for (const l of lines) {
      const d = path(l.pts);
      if (!d) continue;
      if (l.style === 'plot') svg += `<path d="${d}" stroke="${l.color}" stroke-width="9" opacity="0.16"/><path d="${d}" stroke="${l.color}" stroke-width="2"/>`;
      else if (l.style === 'edge') svg += `<path d="${d}" stroke="${l.color}" stroke-width="1.2" opacity="0.75" stroke-dasharray="4 6"/>`;
      else if (l.style === 'working') svg += `<path d="${d}" stroke="${l.color}" stroke-width="2.4" stroke-dasharray="7 6"/>`;
      else if (l.style === 'ruler') svg += `<path d="${d}" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 4"/>`;
      else if (l.style === 'grid') svg += `<path d="${d}" stroke="#8fa3c8" stroke-width="0.7" opacity="0.3"/>`;
      else if (l.style === 'trail') svg += `<path d="${d}" stroke="#ffd9a0" stroke-width="2.2" opacity="0.8" stroke-dasharray="1.4 4.4"/>`;
      else svg += `<path d="${d}" stroke="#ff5a5f" stroke-width="2.2" stroke-dasharray="1 4.4"/>`;
    }
    for (const dot of this.polarDots) {
      const s = see(dot.at);
      if (!s) continue;
      svg += `<circle cx="${s[0].toFixed(1)}" cy="${s[1].toFixed(1)}" r="3.6" fill="#0b0e18" stroke="#ffd9a0" stroke-width="1.6"/>`;
      if (dot.name) svg += `<text x="${s[0].toFixed(1)}" y="${(s[1] + 17).toFixed(1)}" class="polar-name">${dot.name.replace(/[<&]/g, '')}</text>`;
    }
    for (const x of [...dots, ...ends]) {
      const s = see(x);
      if (s) svg += `<circle cx="${s[0].toFixed(1)}" cy="${s[1].toFixed(1)}" r="4.5" fill="#05070f" stroke="#fff" stroke-width="2"/>`;
    }
    if (this.gridOn) {
      for (const lat of [86, 88]) {
        const s = see([30, lat]);
        if (s) svg += `<text x="${s[0].toFixed(1)}" y="${(s[1] - 4).toFixed(1)}" class="grid-name">${lat}°N</text>`;
      }
    }
    if (this.polarNote) {
      const s = see(this.polarNote.at);
      if (s) svg += `<text x="${s[0].toFixed(1)}" y="${(s[1] - 10).toFixed(1)}" class="polar-note">${this.polarNote.text.replace(/[<&]/g, '')}</text>`;
    }
    this.overlay.innerHTML = svg;
  }

  setSun(when: Date | null) {
    if (!when) {
      this.set('night', empty());
      this.set('terminator', empty());
      this.set('subsolar', empty());
      this.sunLine = [];
      this.cross();
      return;
    }
    const poly = darknessPolygon(when, 0);
    this.set('night', { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [poly] } });
    // The polygon's last three points just close it over the pole; the rest is the day/night line.
    this.set('terminator', multiLine([poly.slice(0, -3)]));
    this.sunLine = poly.slice(0, -3);
    this.cross();
    const s = sunPosition(when);
    this.set('subsolar', { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } });
  }

  /** The day / night line as it is drawn now. */
  nightEdge = () => this.sunLine;
  crossPoints = () => this.crossed;
  pinElement = () => this.pin.getElement();

  /** Told wherever the player's mark is put, or dragged through. */
  pinMoved: (p: LngLat) => void = () => {};
  pinAt = (): LngLat => {
    const { lng, lat } = this.pin.getLngLat();
    return [lng, lat];
  };
  setPin(p: LngLat | null) {
    if (p) this.pinMoved(p);
    if (!p) this.pin.remove();
    // Putting it on the map again would take it out of the hand that is dragging it.
    else if (this.pin.getElement().isConnected) this.pin.setLngLat(p);
    else this.pin.setLngLat(p).addTo(this.map);
  }

  // -------------------------------------------------------------- reveal
  reveal(truth: LngLat, guess: LngLat, km: number, what?: { craft?: Craft; name: string; /** Where they were last known to be: they are shown coming from there. */ from?: LngLat }) {
    this.pinEnabled = false;
    this.pin.setDraggable(false);
    // Show what was actually out there: a plane, a boat, a camp on the ice.
    const el = this.truth.getElement();
    el.querySelector('.truth-dot')!.innerHTML = what?.craft ? `<svg viewBox="0 0 24 24" aria-hidden="true">${CRAFT[what.craft]}</svg>` : '';
    el.classList.toggle('has-craft', !!what?.craft);
    el.querySelector('.m-label')!.textContent = what?.name ?? 'true position';
    this.truth.setLngLat(truth).addTo(this.map);
    cancelAnimationFrame(this.arriving);
    const far = what?.from ? distanceKm(what.from, truth) : 0;
    if (what?.from && far > 40 && !STILL) {
      // They did not appear there: they got there. Show the last of the way.
      const way = greatCircle(far > 1500 ? destination(truth, bearing(truth, what.from), 1500) : what.from, truth, 90);
      const t0 = performance.now();
      const glide = (now: number) => {
        // A frame can be stamped a hair before the start: never go backwards.
        const t = Math.max(0, Math.min(1, (now - t0) / 2200));
        this.truth.setLngLat(way[Math.round((1 - (1 - t) ** 2) * (way.length - 1))]);
        if (t < 1) this.arriving = requestAnimationFrame(glide);
      };
      this.truth.setLngLat(way[0]);
      this.arriving = requestAnimationFrame(glide);
    }
    // The path now reaches where they really were.
    if (this.trail.length) this.setTrail([...this.trail, { at: truth }]);
    const miss = greatCircle(guess, truth, 48);
    const mid = greatCircle(guess, truth, 2)[1];
    const drawn = splitAntimeridian(miss).flatMap(below);
    this.set('error', drawn.length ? multiLine(drawn, { label: polar(mid) ? '' : `${fmtKm(km)} off` }) : empty());
    this.polarLines.error = above(miss).map((pts) => ({ pts, color: '', style: 'error' as const }));
    this.polarNote = polar(mid) ? { at: mid, text: `${fmtKm(km)} off` } : null;
    this.drawPolar();
    const span = Math.max(km * 4, 2600);
    this.map.flyTo({
      center: mid,
      // The map measures zoom at the centre's latitude, where a flat map is stretched by 1/cos(latitude).
      // Near a pole that is a factor of ten or more, so take it back out or the result is off the screen.
      zoom: Math.max(0.6, Math.min(6, Math.log2(70450 / span)) + Math.log2(Math.max(0.03, Math.cos((Math.min(89, Math.abs(mid[1])) * Math.PI) / 180)))) - (innerWidth < 900 ? 0.6 : 0),
      duration: 1800,
      padding: this.padding(),
    });
  }

  /** Title-screen drift. Returns a stop function. */
  drift(): () => void {
    let on = true;
    let last = performance.now();
    this.drifting = true;
    const tick = (now: number) => {
      if (!on) return;
      // Thirty steps a second: it turns three degrees in one.
      if (now - last < 32) return void requestAnimationFrame(tick);
      if (!this.map.isMoving()) {
        const c = this.map.getCenter();
        this.map.jumpTo({ center: [c.lng + (now - last) * 0.003, c.lat] });
      }
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => {
      on = this.drifting = false;
    };
  }
}
