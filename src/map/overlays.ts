import type { City, Net } from '../city/data';
import { Reach } from '../city/reach';
import { arc, Path, through, type LngLat } from './geo';

/** Validated for colour-blind readers on the night basemap: Blue Line and Gold Line with the visitor's own gain (YOU), and with pressure on roads, buses and stations (RED). */
export const BLUE = '#338ced', GOLD = '#d28e05', YOU = '#e24d8b', RED = '#e5484d', LIGHT = '#f1eee6';
const NIGHT = '#0a0f2c';

type Json = Record<string, unknown>;
type Feature = { type: 'Feature'; properties: Json; geometry: Json };
/** The parts of a map the overlays use. Mapbox GL JS and the development rig both provide them. */
export interface LayerMap {
  addSource(id: string, source: never): unknown;
  getSource(id: string): unknown;
  addLayer(layer: never): unknown;
  setPaintProperty(layer: string, name: never, value: never): unknown;
  setFilter(layer: string, filter: never): unknown;
  on(type: never, fn: never): unknown;
  queryRenderedFeatures(point: never, options: never): { properties: Record<string, unknown> | null; layer?: { id: string } }[];
  getCanvas(): HTMLCanvasElement;
}
interface Layer {
  id: string; group: string; type: 'background' | 'fill' | 'line' | 'circle' | 'heatmap' | 'fill-extrusion'; source?: string; paint: Json; layout?: Json;
  /** Paint properties that fade with the group, and their value when fully shown. */
  fade: [string, number | ((g: number) => unknown)][];
  /** Shown only once the network has reached this stage. */
  from?: Net;
  /** Paint that follows the stage of the network. The stage is a fraction while one stage becomes the next. */
  staged?: (net: number) => Json;
  filter?: unknown;
}

const collection = (features: Feature[]) => ({ type: 'FeatureCollection', features });
const point = (at: LngLat, properties: Json = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: at } });
const line = (path: LngLat[], properties: Json = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: path } });
/** A circle radius in metres on the ground, as a zoom expression. Dubai sits at 25.2° north. */
const metresWide = (m: number) => ['interpolate', ['exponential', 2], ['zoom'], 0, m / 70_820.6, 22, (m / 70_820.6) * 2 ** 22];
const byZoom = (...stops: number[]) => ['interpolate', ['linear'], ['zoom'], ...stops];
const polygon = (rings: LngLat[][][], properties: Json): Feature => ({ type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates: rings } });
/** A round footprint, for a pillar. */
const disc = (at: LngLat, metres: number, sides = 14): LngLat[] => {
  const k = Math.cos((at[1] * Math.PI) / 180);
  return Array.from({ length: sides + 1 }, (_, i) => { const a = ((i % sides) / sides) * 2 * Math.PI; return [at[0] + (metres * Math.cos(a)) / (111_320 * k), at[1] + (metres * Math.sin(a)) / 110_540] as LngLat; });
};
/** A property that has one value for each stage (`h0`, `h1`, `h2`), read at a stage that may lie between two. */
const between = (name: string, net: number) => {
  const a = Math.floor(net), b = Math.min(2, a + 1), u = +(net - a).toFixed(3);
  return u === 0 ? ['get', name + a] : ['+', ['*', ['get', name + a], 1 - u], ['*', ['get', name + b], u]];
};
/** One hue from nothing to full, for a heat layer. */
const glowOf = (rgb: string, top: string) => ['interpolate', ['linear'], ['heatmap-density'], 0, `rgba(${rgb},0)`, 0.12, `rgba(${rgb},0.22)`, 0.45, `rgba(${rgb},0.62)`, 1, top];
/** Metres of pillar for each rider a day. */
const RISE = 0.04;
/** Communities with fewer residents than this are left out of the map of time saved: large empty ground would otherwise shout loudest. */
export const SMALL = 5000;
/** A road's width on screen from its load, 0 to 1. */
const roadWidth = (v: Json | unknown[]) => byZoom(9, ['*', 2.6, v] as never, 13, ['*', 12, v] as never);

/**
 * Everything drawn on top of the basemaps: lines, stations, the ground within reach, places and communities.
 * One description, added to every year's map, so a change of year never changes the data layer.
 */
export class Overlays {
  onPick: (kind: 'station' | 'community', id: string) => void = () => {};

  private maps = new Set<LayerMap>();
  private data = new Map<string, unknown>();
  private layers: Layer[];
  private want = new Map<string, number>();
  private shown = new Map<string, number>();
  private applied = new Map<string, number>();
  private filters = new Map<string, unknown>();
  private paths: Record<string, Path[]> = {};
  private trims = new Map<string, number>();
  private stage: Net = 0;
  /** The stage as drawn, which glides to the real one so pillars and roads grow and shrink. */
  private level = 0;
  private drawnLevel = -1;
  /** Maps held at a stage of their own: the "before" side of a divider. */
  private pins = new Map<LayerMap, Net>();
  private when = 2026;
  private drawn = -1;

  /** `lit` is true on basemaps with 3D lighting, where a layer must glow to be seen at night. */
  constructor(readonly city: City, private lit: boolean) {
    const tone = (lines: string[]) => (lines.includes('gold') && lines.length === 1 ? 'gold' : lines.includes('blue') && lines.length === 1 ? 'blue' : 'now');
    for (const [id, parts] of Object.entries(city.lines)) {
      this.paths[id] = parts.map((p) => new Path(p));
      this.data.set(`line-${id}`, collection(parts.map((p) => line(p))));
    }
    city.catch.forEach((rings, k) => this.data.set(`catch-${k}`, collection(rings.map((r) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: r } })))));
    this.data.set('stations', collection(city.stations.map((s) => point(s.at, { id: s.id, stage: s.stage, tone: tone(s.lines), approx: s.approx ? 1 : 0 }))));
    // Communities as their own ground: share of residents within a walk of a station today, then what each line adds,
    // and minutes saved on the average trip to the four hubs.
    const reach = new Reach(city), part = (n: number, c: { pop: number }) => +Math.max(0, Math.min(1, n / Math.max(1, c.pop))).toFixed(3);
    this.data.set('areas', collection(city.communities.map((c) => {
      const m = reach.toHubs(c.at);
      return polygon(c.area, { id: String(c.id), s0: part(c.within[0], c), d1: part(c.within[1] - c.within[0], c), d2: part(c.within[2] - c.within[1], c), m1: c.pop < SMALL ? 0 : +Math.max(0, m[0] - m[1]).toFixed(1), m2: c.pop < SMALL ? 0 : +Math.max(0, m[1] - m[2]).toFixed(1) });
    })));
    this.data.set('heat', collection(city.heat.map(([lng, lat, a, b, c]) => point([lng, lat], { a, b, c }))));
    this.data.set('pillars', collection(city.stations.map((s) => ({ type: 'Feature', properties: { id: s.id, tone: tone(s.lines), h0: s.load[0] * RISE, h1: s.load[1] * RISE, h2: s.load[2] * RISE }, geometry: { type: 'Polygon', coordinates: [disc(s.at, 230)] } }))));
    this.data.set('roads', collection(city.roads.map(([path, v, served]) => line(path, { v, f: served ? 0.8 : 1 }))));
    this.data.set('dots', collection((city.new.blue.dots ?? []).map(([lng, lat, g]) => point([lng, lat], { g }))));
    // The Gold Line's route is not published: this joins the places named in the announcement, in order.
    const gold = through(city.gold.map((id) => city.stations.find((s) => s.id === id)!.at));
    this.paths.gold = [new Path(gold)];
    this.data.set('line-gold', collection([line(gold)]));
    this.data.set('lanes', collection(city.lanes.map((l) => line(l.path, { street: l.en, year: l.year }))));
    for (const id of ['reach', 'route', 'movers', 'ring', 'arcs']) this.data.set(id, collection([]));

    const width = byZoom(9, 1.6, 13, 3.2, 16, 6), toneColour = ['match', ['get', 'tone'], 'blue', BLUE, 'gold', GOLD, LIGHT];
    const flat = { 'circle-pitch-alignment': 'map', 'circle-pitch-scale': 'map' };
    this.layers = [
      { id: 'dim', group: 'dim', type: 'background', paint: { 'background-color': NIGHT, 'background-opacity': 0 }, fade: [['background-opacity', 0.5]] },
      ...([0, 1, 2] as Net[]).flatMap((k): Layer[] => {
        const colour = [LIGHT, BLUE, GOLD][k]!;
        return [
          { id: `catch-${k}`, group: 'catch', type: 'fill', source: `catch-${k}`, from: k, paint: { 'fill-color': colour, 'fill-opacity': 0 }, fade: [['fill-opacity', k ? 0.3 : 0.12]] },
          { id: `catch-${k}-edge`, group: 'catch', type: 'line', source: `catch-${k}`, from: k, paint: { 'line-color': colour, 'line-width': 1, 'line-opacity': 0 }, fade: [['line-opacity', k ? 0.8 : 0.35]] },
        ];
      }),
      // Heat: residents who can walk to a station. Today's in white, then what the Blue Line and the Gold Line add, each in its own colour.
      ...([0, 1, 2] as Net[]).map((k): Layer => ({
        id: `heat-${k}`, group: 'heat', type: 'heatmap', source: 'heat', from: k,
        paint: { 'heatmap-weight': ['/', ['get', 'abc'[k]!], 100], 'heatmap-radius': metresWide(440), 'heatmap-intensity': byZoom(9, 0.8, 12, 0.62), 'heatmap-color': glowOf(['241,238,230', '51,140,237', '210,142,5'][k]!, ['rgba(255,255,255,0.92)', 'rgba(170,212,255,0.95)', 'rgba(255,214,128,0.95)'][k]!), 'heatmap-opacity': 0 },
        fade: [['heatmap-opacity', (g) => ['interpolate', ['linear'], ['zoom'], 13.6, g, 14.8, 0]]],
      })),
      ...([0, 1, 2] as Net[]).map((k): Layer => ({
        id: `areas-${k}`, group: 'areas', type: 'fill', source: 'areas', from: k, paint: { 'fill-color': [LIGHT, BLUE, GOLD][k]!, 'fill-opacity': 0 },
        fade: [['fill-opacity', (g) => ['*', g, ['interpolate', ['linear'], ['get', ['s0', 'd1', 'd2'][k]!], 0, 0, 0.02, k ? 0.12 : 0.03, 1, k ? 0.85 : 0.6]]]],
      })),
      // Time given back, community by community: stronger where the average trip gets shorter.
      ...([1, 2] as Net[]).map((k): Layer => ({
        id: `gain-${k}`, group: 'gain', type: 'fill', source: 'areas', from: k, paint: { 'fill-color': YOU, 'fill-opacity': 0 },
        fade: [['fill-opacity', (g) => ['*', g, ['interpolate', ['linear'], ['get', `m${k}`], 0, 0, 1, 0.06, 15, 0.8]]]],
      })),
      // Main roads by their load. `ways` is every road, faint, for context. `roads` thins where a metro line takes traffic off it, and the pale rim under it is what it carried before.
      { id: 'ways', group: 'ways', type: 'line', source: 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': RED, 'line-width': byZoom(9, ['*', 1.4, ['get', 'v']] as never, 13, ['*', 4.5, ['get', 'v']] as never), 'line-opacity': 0 }, fade: [['line-opacity', 0.4]] },
      // The share of a road's traffic a metro line takes off it, as a pale stripe along its edge that grows as the road thins.
      { id: 'roads-was', group: 'roads', type: 'line', source: 'roads', filter: ['<', ['get', 'f'], 1], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': LIGHT, 'line-width': 0, 'line-opacity': 0 }, fade: [['line-opacity', 0.85]],
        staged: (net) => { const p = Math.min(1, net), freed = ['*', ['-', 1, ['get', 'f']], p]; return { 'line-width': roadWidth(['*', ['get', 'v'], freed]), 'line-offset': roadWidth(['*', ['get', 'v'], ['-', 0.5, ['/', freed, 2]]]) }; } },
      { id: 'roads', group: 'roads', type: 'line', source: 'roads', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': RED, 'line-width': 1, 'line-opacity': 0 }, fade: [['line-opacity', 0.9]],
        staged: (net) => { const p = Math.min(1, net), freed = ['*', ['-', 1, ['get', 'f']], p]; return { 'line-width': roadWidth(['*', ['get', 'v'], ['-', 1, freed]]), 'line-offset': roadWidth(['*', ['get', 'v'], ['/', freed, -2]]) }; } },
      { id: 'reach', group: 'reach', type: 'circle', source: 'reach', paint: { 'circle-radius': metresWide(800), 'circle-color': YOU, 'circle-opacity': 0, ...flat }, fade: [['circle-opacity', (g) => ['*', g, ['get', 'a']]]] },
      { id: 'ring', group: 'ring', type: 'circle', source: 'ring', paint: { 'circle-radius': metresWide(800), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': LIGHT, 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0, ...flat }, fade: [['circle-stroke-opacity', 0.9]] },
      ...(['red', 'green', 'blue'] as const).map((id): Layer => ({
        id: `line-${id}`, group: 'lines', type: 'line', source: `line-${id}`, from: id === 'blue' ? 1 : 0, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': id === 'blue' ? BLUE : LIGHT, 'line-width': width, 'line-opacity': 0 }, fade: [['line-opacity', id === 'blue' ? 1 : 0.7]],
      })),
      { id: 'line-gold-glow', group: 'lines', type: 'line', source: 'line-gold', from: 2, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': GOLD, 'line-width': byZoom(9, 6, 13, 12, 16, 20), 'line-opacity': 0 }, fade: [['line-opacity', (g) => ['interpolate', ['linear'], ['zoom'], 13.2, 0.3 * g, 14.8, 0]]] },
      { id: 'line-gold', group: 'lines', type: 'line', source: 'line-gold', from: 2, layout: { 'line-join': 'round' }, paint: { 'line-color': GOLD, 'line-width': width, 'line-dasharray': [2.2, 1.4], 'line-opacity': 0 }, fade: [['line-opacity', (g) => ['interpolate', ['linear'], ['zoom'], 13.2, g, 14.8, 0]]] },
      // Bus lanes fade as the camera comes close, where the basemap draws the lane itself.
      { id: 'lanes', group: 'lanes', type: 'line', source: 'lanes', filter: ['<=', ['get', 'year'], 2026], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': RED, 'line-width': byZoom(9, 2.2, 13, 4.5, 16, 7), 'line-opacity': 0 }, fade: [['line-opacity', (g) => ['interpolate', ['linear'], ['zoom'], 14.6, g, 16.4, 0]]] },
      { id: 'lanes-on', group: 'lanes', type: 'line', source: 'lanes', filter: ['==', ['get', 'street'], ''], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': LIGHT, 'line-width': byZoom(9, 3.4, 13, 6.5, 16, 9), 'line-opacity': 0 }, fade: [['line-opacity', 1]] },
      { id: 'arcs', group: 'arcs', type: 'line', source: 'arcs', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'tone'], 'blue', BLUE, 'gold', GOLD, 'you', YOU, 'red', RED, LIGHT], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['*', 0.7, ['get', 'w']], 14, ['*', 1.5, ['get', 'w']]], 'line-opacity': 0 }, fade: [['line-opacity', 0.75]] },
      { id: 'route', group: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': LIGHT, 'line-width': byZoom(12, 2, 16, 5), 'line-opacity': 0 }, fade: [['line-opacity', 0.9]] },
      // Community outlines. The fill is almost nothing: it is there so the whole area answers a click.
      { id: 'nodes', group: 'nodes', type: 'fill', source: 'areas', paint: { 'fill-color': LIGHT, 'fill-opacity': 0 }, fade: [['fill-opacity', 0.04]] },
      { id: 'nodes-edge', group: 'nodes', type: 'line', source: 'areas', layout: { 'line-join': 'round' }, paint: { 'line-color': LIGHT, 'line-width': byZoom(9, 0.5, 13, 1.2), 'line-opacity': 0 }, fade: [['line-opacity', 0.42]] },
      { id: 'nodes-on', group: 'nodes-on', type: 'fill', source: 'areas', filter: ['in', ['get', 'id'], ['literal', []]], paint: { 'fill-color': BLUE, 'fill-opacity': 0 }, fade: [['fill-opacity', 0.4]] },
      { id: 'nodes-on-edge', group: 'nodes-on', type: 'line', source: 'areas', filter: ['in', ['get', 'id'], ['literal', []]], layout: { 'line-join': 'round' }, paint: { 'line-color': LIGHT, 'line-width': byZoom(9, 1.2, 13, 2.4), 'line-opacity': 0 }, fade: [['line-opacity', 0.95]] },
      { id: 'dots', group: 'dots', type: 'circle', source: 'dots', paint: { 'circle-radius': byZoom(10, 1.3, 14, 3.4), 'circle-color': LIGHT, 'circle-opacity': 0 }, fade: [['circle-opacity', 0.85]] },
      { id: 'stations', group: 'stations', type: 'circle', source: 'stations', filter: ['all', ['<=', ['get', 'stage'], 0], ['==', ['get', 'approx'], 0]], paint: { 'circle-radius': byZoom(9, 1.8, 12, 3.4, 15, 6.5), 'circle-color': toneColour, 'circle-opacity': 0, 'circle-stroke-color': NIGHT, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0 }, fade: [['circle-opacity', 1], ['circle-stroke-opacity', 1]] },
      // Gold Line places are rings, not dots: their exact positions are not published.
      { id: 'stations-approx', group: 'stations', type: 'circle', source: 'stations', filter: ['all', ['<=', ['get', 'stage'], 0], ['==', ['get', 'approx'], 1]], paint: { 'circle-radius': byZoom(9, 4, 12, 7, 15, 11), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': GOLD, 'circle-stroke-width': 2, 'circle-stroke-opacity': 0 }, fade: [['circle-stroke-opacity', 1]] },
      // Riders a day as pillars. The pale cap is what a station carried before the stage on show.
      { id: 'pillars-was', group: 'pillars', type: 'fill-extrusion', source: 'pillars', paint: { 'fill-extrusion-color': RED, 'fill-extrusion-height': 0, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0 }, fade: [['fill-extrusion-opacity', 0.32]],
        // Only stations that lose riders at this stage have a cap.
        staged: (net) => { const k = Math.ceil(net), was = ['get', `h${Math.max(0, k - 1)}`], now = between('h', net); return { 'fill-extrusion-height': ['max', was, now], 'fill-extrusion-base': now, filter: ['>', was, ['get', `h${k}`]] }; } },
      { id: 'pillars', group: 'pillars', type: 'fill-extrusion', source: 'pillars', paint: { 'fill-extrusion-color': ['match', ['get', 'tone'], 'blue', BLUE, 'gold', GOLD, RED], 'fill-extrusion-height': 0, 'fill-extrusion-opacity': 0 }, fade: [['fill-extrusion-opacity', 0.92]],
        // A station that isn't open yet has no pillar.
        staged: (net) => ({ 'fill-extrusion-height': between('h', net), filter: ['>', ['get', `h${Math.ceil(net)}`], 0] }) },
      { id: 'movers', group: 'movers', type: 'circle', source: 'movers', paint: { 'circle-radius': byZoom(12, 5, 16, 9), 'circle-color': ['match', ['get', 'tone'], 'new', RED, LIGHT], 'circle-opacity': 0, 'circle-stroke-color': NIGHT, 'circle-stroke-width': 2, 'circle-stroke-opacity': 0 }, fade: [['circle-opacity', 1], ['circle-stroke-opacity', 1]] },
    ];
  }

  /** Adds every layer to a map whose style has loaded. */
  attach(map: LayerMap) {
    this.maps.add(map);
    const glow = (l: Layer) => (this.lit && l.type !== 'heatmap' ? { [`${l.type}-emissive-strength`]: 1 } : {});
    for (const [id, data] of this.data) map.addSource(`fd-${id}`, { type: 'geojson', data } as never);
    for (const l of this.layers) {
      const { filter: only, ...at } = (l.staged?.(this.level) ?? {}) as Record<string, Json>, paint = { ...l.paint, ...at, ...glow(l) };
      for (const [name, full] of l.fade) paint[name] = this.value(full, this.shown.get(l.id) ?? 0);
      map.addLayer({ id: `fd-${l.id}`, type: l.type, ...(l.source && { source: `fd-${l.source}` }), ...(l.layout && { layout: l.layout }), paint, ...((this.filters.get(l.id) ?? only ?? l.filter) ? { filter: this.filters.get(l.id) ?? only ?? l.filter } : {}) } as never);
    }
    // One listener for every layer, so a station drawn over a community is the one that answers.
    const under = (e: { point: { x: number; y: number } }) => {
      const reach = 6, box = [[e.point.x - reach, e.point.y - reach], [e.point.x + reach, e.point.y + reach]];
      const layers = ['stations', 'stations-approx', 'nodes'].filter((l) => (this.shown.get(l) ?? 0) > 0.3).map((l) => `fd-${l}`);
      const hit = layers.length ? map.queryRenderedFeatures(box as never, { layers } as never)[0] : undefined;
      return hit?.properties?.id ? { kind: hit.layer?.id === 'fd-nodes' ? 'community' as const : 'station' as const, id: String(hit.properties.id) } : null;
    };
    map.on('click' as never, ((e: { point: { x: number; y: number } }) => { const hit = under(e); if (hit) this.onPick(hit.kind, hit.id); }) as never);
    map.on('mousemove' as never, ((e: { point: { x: number; y: number } }) => { map.getCanvas().style.cursor = under(e) ? 'pointer' : ''; }) as never);
  }
  detach(map: LayerMap) { this.maps.delete(map); this.pins.delete(map); }

  /** Holds one map at a stage of its own, for the "before" side of a divider. Null lets it follow the rest again. */
  pin(map: LayerMap, net: Net | null) {
    if (net == null) { if (!this.pins.delete(map)) return; } else this.pins.set(map, net);
    this.applied.clear();
    this.drawnLevel = -1;
    try { for (const [id, f] of Object.entries(this.stations(net ?? this.stage))) map.setFilter(`fd-${id}`, f as never); } catch { /* a map being removed */ }
  }
  unpin() { for (const map of [...this.pins.keys()]) this.pin(map, null); }
  private stations(net: Net) {
    return { stations: ['all', ['<=', ['get', 'stage'], net], ['==', ['get', 'approx'], 0]], 'stations-approx': ['all', ['<=', ['get', 'stage'], net], ['==', ['get', 'approx'], 1]] };
  }

  private value(full: number | ((g: number) => unknown), g: number) { return typeof full === 'number' ? +(full * g).toFixed(3) : full(+g.toFixed(3)); }
  private each(run: (map: LayerMap) => void) { for (const map of this.maps) try { run(map); } catch { /* a map being removed */ } }

  /** Which groups are on, from 0 to 1. Anything not named fades away. */
  only(groups: Record<string, number>) {
    this.want.clear();
    for (const [g, v] of Object.entries(groups)) this.want.set(g, v);
  }
  show(group: string, on = 1) { this.want.set(group, on); }
  /** True where a visitor can click this group right now. */
  visible(group: string) { return (this.want.get(group) ?? 0) > 0; }

  /** The stage of the network: today, with the Blue Line, with the Gold Line. */
  get net() { return this.stage; }
  set net(net: Net) {
    if (net === this.stage) return;
    this.stage = net;
    for (const [id, f] of Object.entries(this.stations(net))) {
      this.filters.set(id, f);
      this.each((map) => { if (!this.pins.has(map)) map.setFilter(`fd-${id}`, f as never); });
    }
  }
  /** Jumps pillars and roads to the stage at once, with no glide: for a step that starts at a stage. */
  settle() { this.level = this.stage; }

  filter(layer: string, filter: unknown) {
    this.filters.set(layer, filter);
    this.each((map) => map.setFilter(`fd-${layer}`, filter as never));
  }
  paint(layer: string, name: string, value: unknown) {
    const l = this.layers.find((x) => x.id === layer)!;
    l.paint[name] = value;
    this.each((map) => map.setPaintProperty(`fd-${layer}`, name as never, value as never));
  }
  private put(source: string, features: Feature[]) {
    const data = collection(features);
    this.data.set(source, data);
    this.each((map) => (map.getSource(`fd-${source}`) as { setData(d: unknown): void } | undefined)?.setData(data));
  }

  /** Communities to pick out, in a colour. */
  highlight(ids: number[], colour = BLUE, solid = true) {
    for (const l of ['nodes-on', 'nodes-on-edge']) this.filter(l, ['in', ['get', 'id'], ['literal', ids.map(String)]]);
    // Outline only where the fill underneath already says something.
    this.paint('nodes-on', 'fill-color', solid ? colour : 'rgba(0,0,0,0)');
  }
  /** Which kind of place the dots and their arcs show. Null shows them all. */
  places(group: number | null) { for (const l of ['dots', 'arcs']) this.filter(l, group == null ? ['>=', ['get', 'g'], -1] : ['==', ['get', 'g'], group]); }
  /** The year on the map, which decides which bus lanes exist. */
  set year(year: number) { if (year !== this.when) { this.when = year; this.filter('lanes', ['<=', ['get', 'year'], year]); } }
  /** A street's bus lane to pick out, by its English name. */
  lane(street: string | null) { this.filter('lanes-on', ['==', ['get', 'street'], street ?? '']); }
  /** Trips drawn as bowed lines from an origin to each destination. `u` draws the first part of every arc, from 0 to 1. */
  arcs(list: { from: LngLat; to: LngLat; g?: number; tone?: string; w?: number }[], u = 1) {
    const steps = 10, n = list.length ? Math.max(1, Math.round(u * steps)) : 0;
    if (n === this.drawn && list.length) return;
    this.drawn = list.length ? n : -1;
    this.put('arcs', list.map((a) => line(arc(a.from, a.to, 0.22, steps).slice(0, n + 1), { g: a.g ?? -1, tone: a.tone ?? 'now', w: a.w ?? 1 })));
  }
  /** Stations a visitor can reach, each with how strongly to show it. */
  reach(stations: { at: LngLat; a: number }[], colour = YOU) {
    this.paint('reach', 'circle-color', colour);
    this.put('reach', stations.map((s) => point(s.at, { a: s.a })));
  }
  /** An 800 m ring round one place. */
  ring(at: LngLat | null) { this.put('ring', at ? [point(at)] : []); }
  route(path: LngLat[] | null) { this.put('route', path ? [line(path)] : []); }
  movers(list: { at: LngLat; tone: 'old' | 'new' }[]) { this.put('movers', list.map((m) => point(m.at, { tone: m.tone }))); }
  /** Draws only the first part of a line, from 0 to 1 of its length. */
  trim(id: 'red' | 'green' | 'blue' | 'gold', u: number) {
    const last = this.trims.get(id) ?? 1;
    if (Math.abs(u - last) < 0.006 && u !== 1 && u !== 0) return;
    this.trims.set(id, u);
    this.put(`line-${id}`, this.paths[id]!.map((p) => line(u >= 1 ? p.points : p.first(p.length * u))));
  }

  /** Only the roads the Blue Line serves, or all of them. */
  served(only: boolean) { this.filter('roads', only ? ['<', ['get', 'f'], 1] : ['>=', ['get', 'f'], 0]); }
  /** Whether pillars and roads have reached the stage on show. */
  get settled() { return this.level === this.stage; }

  frame(dt: number) {
    for (const l of this.layers) {
      const goal = (this.want.get(l.group) ?? 0) * (l.from != null && l.from > this.stage ? 0 : 1), now = this.shown.get(l.id) ?? 0;
      const next = Math.abs(goal - now) < 0.004 ? goal : Math.max(0, Math.min(1, now + Math.sign(goal - now) * Math.min(Math.abs(goal - now), Math.max(0, dt) * 1.8)));
      this.shown.set(l.id, next);
      if (this.applied.get(l.id) === next) continue;
      this.applied.set(l.id, next);
      // A map held at an earlier stage never shows what a later line adds.
      for (const [name, full] of l.fade) this.each((map) => map.setPaintProperty(`fd-${l.id}`, name as never, this.value(full, l.from != null && l.from > (this.pins.get(map) ?? this.stage) ? 0 : next) as never));
    }
    // Pillars and roads glide from one stage to the next in about a second and a half.
    if (this.level !== this.stage) this.level = Math.abs(this.stage - this.level) < 0.01 ? this.stage : this.level + Math.sign(this.stage - this.level) * Math.min(Math.abs(this.stage - this.level), dt * 0.7);
    if (this.drawnLevel === this.level) return;
    this.drawnLevel = this.level;
    for (const l of this.layers) if (l.staged) this.each((map) => { for (const [name, v] of Object.entries(l.staged!(this.pins.get(map) ?? this.level))) if (name === 'filter') { if (!this.filters.has(l.id)) map.setFilter(`fd-${l.id}`, v as never); } else map.setPaintProperty(`fd-${l.id}`, name as never, v as never); });
  }
}
