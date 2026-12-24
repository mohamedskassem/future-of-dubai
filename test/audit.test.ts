import { expect, it } from 'vitest';
import { compare, summarise, tilesets, type Style } from '../src/audit/inventory';
import { report } from '../src/audit/report';

const now: Style = {
  name: 'Now', sources: { a: { type: 'vector', url: 'mapbox://pixonal.roads,mapbox.mapbox-streets-v8' } },
  layers: [{ id: 'road', type: 'line', source: 'a' }, { id: 'old-bridge', type: 'model', source: 'a' }, { id: 'land', type: 'background' }],
};
const later: Style = {
  name: 'Later <b>', imports: [{ id: 'basemap', url: 'mapbox://styles/mapbox/standard' }],
  sources: { a: { type: 'vector', url: 'mapbox://pixonal.roads,pixonal.blue-line' } },
  layers: [{ id: 'road', type: 'line', source: 'a', paint: { 'line-width': 2 } }, { id: 'land', type: 'background' }, { id: 'metro-station', type: 'model', source: 'a', layout: { visibility: 'none' } }],
};

it('lists every tileset of a combined source once', () => expect(tilesets(now)).toEqual(['mapbox.mapbox-streets-v8', 'pixonal.roads']));
it('summarises a style', () => {
  const s = summarise(later);
  expect(s).toMatchObject({ layers: 3, three: ['metro-station'], hidden: ['metro-station'], topical: ['metro-station'], imports: ['mapbox://styles/mapbox/standard'] });
});
it('says what a year changes', () => expect(compare(now, later)).toEqual({
  added: ['metro-station'], removed: ['old-bridge'], changed: ['road'], tilesetsAdded: ['pixonal.blue-line'], tilesetsRemoved: ['mapbox.mapbox-streets-v8'],
}));
it('writes a report with no token in it and all the data', () => {
  const token = 'pk.test-token';
  const html = report({ made: '2026-12-24T10:00:00Z', summaries: { 2026: summarise(now), 2029: summarise(later) }, changes: { '2026 to 2029': compare(now, later) }, tiles: [], styles: { 2029: { ...later, sprite: `https://x/?access_token=${token}` } } },
    [{ name: 'Creek', year: 2029, center: [55.3, 25.2], zoom: 15, pitch: 60, bearing: 0, image: 'data:image/jpeg;base64,xx', complete: false }], token);
  expect(html).not.toContain(token);
  expect(html).toContain('Later &#60;b&#62;');
  const data = JSON.parse(html.match(/id="audit">(.*?)<\/script>/s)![1]!);
  expect(data.styles[2029].layers).toHaveLength(3);
  expect(data.shots[0]).not.toHaveProperty('image');
});
