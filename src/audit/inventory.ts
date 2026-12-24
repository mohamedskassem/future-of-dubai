/** Reads a Mapbox style and says what is in it. Nothing here can change a style. */

export interface StyleLayer { id: string; type: string; source?: string; 'source-layer'?: string; slot?: string; minzoom?: number; maxzoom?: number; layout?: Record<string, unknown>; [key: string]: unknown }
export interface Style {
  name?: string; owner?: string; visibility?: string; created?: string; modified?: string;
  sources?: Record<string, { type: string; url?: string; [key: string]: unknown }>;
  layers?: StyleLayer[];
  imports?: { id: string; url?: string; config?: unknown }[];
  models?: Record<string, unknown>;
  lights?: unknown; terrain?: unknown; fog?: unknown; projection?: unknown;
  center?: [number, number]; zoom?: number; pitch?: number; bearing?: number;
  [key: string]: unknown;
}

/** Every tileset a style draws from, without the mapbox:// prefix. One source may combine several. */
export function tilesets(style: Style) {
  const found = new Set<string>();
  for (const s of Object.values(style.sources ?? {})) if (s.url?.startsWith('mapbox://')) for (const id of s.url.slice(9).split(',')) found.add(id);
  return [...found].sort();
}

const TOPIC = /metro|station|line|rail|train|viaduct|bridge|tunnel|underground|entrance|blue|gold|difc|zabeel|mustaqbal|creek|emaar|festival/i;

export function summarise(style: Style) {
  const layers = style.layers ?? [], byType: Record<string, number> = {};
  for (const l of layers) byType[l.type] = (byType[l.type] ?? 0) + 1;
  return {
    name: style.name ?? '', modified: style.modified ?? '', visibility: style.visibility ?? '',
    imports: (style.imports ?? []).map((i) => i.url ?? i.id),
    lights: style.lights != null, terrain: style.terrain != null, fog: style.fog != null,
    layers: layers.length, byType,
    hidden: layers.filter((l) => l.layout?.visibility === 'none').map((l) => l.id),
    three: layers.filter((l) => ['model', 'fill-extrusion', 'building'].includes(l.type)).map((l) => l.id),
    models: Object.keys(style.models ?? {}),
    tilesets: tilesets(style),
    topical: layers.filter((l) => TOPIC.test(`${l.id} ${l['source-layer'] ?? ''}`)).map((l) => l.id),
  };
}

/** What a later year adds, drops or restyles. Decides whether one map can change years layer by layer. */
export function compare(before: Style, after: Style) {
  const a = new Map((before.layers ?? []).map((l) => [l.id, JSON.stringify(l)])), b = new Map((after.layers ?? []).map((l) => [l.id, JSON.stringify(l)]));
  const was = new Set(tilesets(before)), now = new Set(tilesets(after));
  return {
    added: [...b.keys()].filter((id) => !a.has(id)),
    removed: [...a.keys()].filter((id) => !b.has(id)),
    changed: [...b.keys()].filter((id) => a.has(id) && a.get(id) !== b.get(id)),
    tilesetsAdded: [...now].filter((t) => !was.has(t)),
    tilesetsRemoved: [...was].filter((t) => !now.has(t)),
  };
}
