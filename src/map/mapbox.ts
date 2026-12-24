import mapboxgl from 'mapbox-gl';
import { begin, language } from '../app';
import type { OneMap } from './stage';
import { onFirstTile } from './fromDisk';
import { BASEMAPS } from './styles';

/** How long a basemap may take to settle once it starts to draw, and to draw anything at all before it counts as failed. */
const SETTLE = 12_000, GIVE_UP = 45_000;

/** Runs the experience on Pixonal's own basemaps, one style for each year. */
export function play(token: string) {
  mapboxgl.accessToken = token;
  return begin((container, year, pose) => {
    const map = new mapboxgl.Map({ container, style: BASEMAPS[year], ...pose, projection: 'mercator', antialias: true, language: language() });
    const ready = new Promise<void>((done, fail) => {
      let styled = false, drawing = false;
      const show = () => {
        if (!styled || !drawing) return;
        // The first map may show as it fills in.
        if (year === 2026) done();
        map.once('idle', () => done());
        setTimeout(done, SETTLE);
      };
      onFirstTile(map, () => { drawing = true; show(); });
      map.once('style.load', () => {
        styled = true;
        // Dubai is flat and the layers lie at ground level; terrain would hide them. This changes the page, not the style.
        if (map.getTerrain()) map.setTerrain(null);
        show();
      });
      // One missing tile, icon or model is no reason to stop; a style that never arrives is.
      const address = `${BASEMAPS[year].slice('mapbox://styles'.length)}?`;
      map.on('error', (e) => { console.error(e.error); if (!styled && (e.error as { url?: string }).url?.includes(address)) fail(e.error); });
      setTimeout(() => fail(new Error(`The ${year} basemap ${styled ? 'opened but drew nothing' : 'took too long'}`)), GIVE_UP);
    });
    return { map: map as unknown as OneMap, ready };
  }, true);
}
