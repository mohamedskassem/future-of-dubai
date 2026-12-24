/** Pixonal's Future of Dubai basemaps, as listed in the brief. Read-only: never write to these styles. */
export const BASEMAPS = {
  2026: 'mapbox://styles/pixonal/csp1l7ur4sh7wr9yvbu35bpp5', // Future of Dubai Night 2026 now
  2027: 'mapbox://styles/pixonal/cke0bh3n3x2t98vncqta3r3n9', // Al Mustaqbal Street
  2029: 'mapbox://styles/pixonal/cx14ko1e4a3f4n037lp4z9yh8', // Blue Line
  2032: 'mapbox://styles/pixonal/c3uz6w0wnuefbyb8fkq53agnw', // Gold Line
  2040: 'mapbox://styles/pixonal/cmkx36qxo69ftmphsu1h4hpiz', // DIFC Zabeel District
} as const;

export type BasemapYear = keyof typeof BASEMAPS;
