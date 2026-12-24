/**
 * Development rig. Runs the tour on an empty ground so layers, motion and words can be tested without a token.
 * It is not a basemap, and it is never part of the production build.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibre from 'maplibre-gl';
import { app, begin } from './app';
import type { OneMap } from './map/stage';

maplibre.setWorkerUrl(new URL('./maplibre-gl-worker.mjs', location.href).href);
const GROUND = { 2026: '#141c47', 2027: '#16204d', 2029: '#152348', 2032: '#1a1f4c', 2040: '#1c2150' };

void begin((container, year, pose) => {
  const map = new maplibre.Map({
    container, ...pose, attributionControl: false, maxPitch: 80, canvasContextAttributes: { antialias: true },
    style: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': GROUND[year] } }] },
  });
  return { map: map as unknown as OneMap, ready: new Promise<void>((done) => map.once('load', () => done())) };
}, false);
const badge = Object.assign(document.createElement('p'), { textContent: 'Test rig: no basemap' });
badge.style.cssText = 'position:absolute;z-index:4;bottom:96px;inset-inline-end:var(--edge);margin:0;font-size:14px;color:var(--gain);pointer-events:none';
app.append(badge);
