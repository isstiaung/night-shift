/**
 * The atlas layer: names of oceans, seas and landmarks, and the great lines of latitude.
 * The base map labels countries and towns but no sea or desert, and the people on the radio
 * talk about both ("I crossed the Red Sea a long while back"). Anything a caller or the
 * narrator names should be findable on the globe; add it here if it is not.
 *
 * Names with a dispute attached are left out on purpose (the gulf between Iran and Arabia,
 * the sea south of China, the sea between Japan and Korea).
 */
import type { LngLat } from './geo';

/** [name, where the label sits, size: 3 oceans, 2 seas and deserts, 1 smaller features] */
const NAMES: [string, LngLat, 1 | 2 | 3][] = [
  ['North Atlantic Ocean', [-42, 31], 3],
  ['South Atlantic Ocean', [-16, -27], 3],
  ['North Pacific Ocean', [-165, 32], 3],
  ['North Pacific Ocean', [160, 24], 3],
  ['South Pacific Ocean', [-128, -27], 3],
  ['Indian Ocean', [78, -24], 3],
  ['Southern Ocean', [70, -58], 3],
  ['Southern Ocean', [-110, -62], 3],
  ['Southern Ocean', [130, -47], 2],
  ['Arctic Ocean', [-150, 81], 3],
  ['Arctic Ocean', [40, 86.5], 3],
  ['Arabian Sea', [63.5, 15.5], 2],
  ['Bay of Bengal', [88.5, 14], 2],
  ['Lakshadweep Sea', [74.6, 8.6], 1],
  ['Andaman Sea', [96, 11.5], 1],
  ['Red Sea', [38.2, 20.3], 2],
  ['Gulf of Aden', [48, 12.4], 1],
  ['Gulf of Oman', [59.6, 24.6], 1],
  ['Mediterranean Sea', [18.5, 34.8], 2],
  ['Great Australian Bight', [130.5, -35.2], 2],
  ['Mozambique Channel', [41.2, -18.5], 1],
  ['Tasman Sea', [160, -39], 2],
  ['Barents Sea', [40, 74], 2],
  ['Kara Sea', [70, 75.8], 1],
  ['Greenland Sea', [-5, 76], 1],
  ['Norwegian Sea', [2, 68], 1],
  ['Labrador Sea', [-55, 57], 1],
  ['Caribbean Sea', [-75, 15], 2],
  ['Bering Sea', [-178, 58], 2],
  ['Sahara', [9, 23.5], 3],
  ['Arabian Peninsula', [46.5, 22.5], 2],
  ['Niger River', [-0.5, 16.2], 1],
  ['Maldives', [73.2, 2.6], 1],
  ['Lakshadweep', [72.7, 11.6], 1],
  ['Mount Kilimanjaro', [37.35, -3.07], 1],
];

const TROPIC = 23.44;
/** [name, latitude] */
const LINES: [string, number][] = [
  ['Equator', 0],
  ['Tropic of Cancer', TROPIC],
  ['Tropic of Capricorn', -TROPIC],
  ['Arctic Circle', 90 - TROPIC],
  ['Antarctic Circle', -(90 - TROPIC)],
];

export const GEO_NAMES: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: NAMES.map(([name, at, size]) => ({ type: 'Feature', properties: { name, size }, geometry: { type: 'Point', coordinates: at } })),
};

/** Each line is cut in four so its name repeats round the globe instead of sitting on the far side. */
export const GEO_LINES: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: LINES.flatMap(([name, lat]) =>
    [-180, -90, 0, 90].map((from) => ({
      type: 'Feature' as const,
      properties: { name },
      geometry: { type: 'LineString' as const, coordinates: Array.from({ length: 19 }, (_, i) => [from + i * 5, lat]) },
    })),
  ),
};
