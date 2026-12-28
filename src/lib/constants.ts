/**
 * Basemaps. The vector ones are OpenFreeMap styles (free, keyless, OpenStreetMap data)
 * and carry place labels; satellite is Esri World Imagery with no labels.
 */
export const MAP_STYLES = {
  dark: { label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark' },
  blue: { label: 'Midnight blue', url: 'https://tiles.openfreemap.org/styles/fiord' },
  light: { label: 'Light', url: 'https://tiles.openfreemap.org/styles/positron' },
  streets: { label: 'Streets', url: 'https://tiles.openfreemap.org/styles/liberty' },
  satellite: { label: 'Satellite', url: null },
} as const;

export type MapStyleKey = keyof typeof MAP_STYLES;

export const SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const MAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export const MAX_PLANES = 24000;

/** Stop extrapolating a position this long after its last report (seconds). */
export const MAX_EXTRAPOLATION_S = 5 * 60;
/** An aircraft that left coverage at cruise is carried along its last heading for this long. */
export const ESTIMATE_MAX_S = 2 * 60 * 60;

/** Older than this, an aircraft is drawn greyed out: we no longer know where it is. */
export const STALE_AFTER_S = 5 * 60;

export const EMERGENCY_SQUAWKS: Record<string, string> = {
  '7500': 'Unlawful interference',
  '7600': 'Radio failure',
  '7700': 'General emergency',
};

export const SITE_NAME = 'Planegaze';
export const SITE_URL = 'https://planegaze.com';

/** Plane silhouette pointing up, in a 240x240 box. Used for the logo and the map sprite. */
export const PLANE_PATH =
  'M120 18 L146 108 L226 150 L226 174 L148 152 L141 200 L166 218 L166 232 L120 221 L74 232 L74 218 L99 200 L92 152 L14 174 L14 150 L94 108 Z';

/** Open elevation tiles (Mapzen Terrarium on AWS Open Data); no key needed. */
export const TERRAIN_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
