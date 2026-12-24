import mapboxgl from 'mapbox-gl';
import { BASEMAPS, type BasemapYear } from '../map/styles';
import { onFirstTile } from '../map/fromDisk';
import { compare, summarise, type Style } from './inventory';
import { report, type Shot, type TileInfo, type View } from './report';

const view = (name: string, lng: number, lat: number, zoom: number, pitch: number, bearing: number): View => ({ name, center: [lng, lat], zoom, pitch, bearing });

/** Places from the brief. Station positions are from OpenStreetMap; the corridor and district views are approximate. */
const VIEWS: Record<BasemapYear, View[]> = {
  2026: [
    view('BurJuman, opening view of Let Go', 55.303941, 25.25499, 16.9, 64, -24),
    view('BurJuman, whole circle', 55.303941, 25.25499, 14.6, 0, 0),
    view('Sobha Realty station, beside Dubai Marina', 55.1475417, 25.0799429, 16.9, 62, 18),
    view('Sobha Realty station, whole circle', 55.1475417, 25.0799429, 14.6, 0, 0),
    view('Creek station', 55.3390384, 25.2188806, 16.9, 66, 150),
    view('Creek crossing, before the Blue Line', 55.346, 25.2137, 15.6, 66, 127),
    view('Al Mustaqbal Street, before the works', 55.2844, 25.2146, 16, 60, 40),
    view('Emirates Towers, across the street', 55.2857, 25.2165, 17, 58, 118),
    view('DIFC Zabeel, before', 55.287, 25.211, 15.6, 60, -30),
  ],
  2027: [
    view('Al Mustaqbal Street, wide', 55.2844, 25.2146, 15.2, 55, 40),
    view('Al Mustaqbal Street, close', 55.2844, 25.2146, 17, 68, 40),
    view('Emirates Towers, across the street', 55.2857, 25.2165, 17, 58, 118),
  ],
  2029: [
    view('Blue Line, whole', 55.385, 25.175, 12, 30, 0),
    view('Creek crossing', 55.346, 25.2137, 15.6, 66, 127),
    view('Creek crossing, beside the deck', 55.346, 25.2137, 17.2, 76, 95),
    view('Emaar Properties station', 55.3593284, 25.1909908, 17.4, 70, -30),
    view('Festival City station', 55.3534339, 25.2090063, 17.4, 70, 30),
    view('Auto Market station', 55.3697044, 25.1759435, 17, 66, 20),
    view('International City 1 station', 55.4108605, 25.1619409, 17, 66, 20),
    view('International City 2 station', 55.400315, 25.1384426, 17, 66, 20),
    view('Dubai Silicon Oasis station', 55.3887768, 25.1202857, 17, 66, 20),
    view('Academic City station', 55.4007515, 25.1089588, 17, 66, 20),
  ],
  2032: [view('Gold Line, whole city', 55.27, 25.19, 11.4, 35, 0), view('Muhaisanah 2', 55.4217, 25.2641, 14.2, 46, -30)],
  2040: [
    view('DIFC Zabeel District', 55.287, 25.211, 15.6, 60, -30),
    view('DIFC Zabeel District, from Emirates Towers', 55.2844, 25.2146, 15.4, 56, 122),
    view('DIFC Zabeel District, close', 55.287, 25.211, 17, 70, 60),
    view('Emirates Towers, where the crossing goes', 55.2857, 25.2165, 17, 58, 118),
  ],
};

const YEARS = Object.keys(BASEMAPS).map(Number) as BasemapYear[];

async function json<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

async function tileInfo(id: string, token: string): Promise<TileInfo> {
  try {
    const t = await json<{ bounds?: number[]; minzoom?: number; maxzoom?: number; vector_layers?: { id: string }[] }>(`https://api.mapbox.com/v4/${id}.json?secure&access_token=${token}`);
    return { id, bounds: t.bounds, minzoom: t.minzoom, maxzoom: t.maxzoom, layers: (t.vector_layers ?? []).map((l) => l.id) };
  } catch (e) {
    return { id, layers: [], error: String((e as Error).message) };
  }
}

/** A view of a tileset that only exists from this year on, so new models are seen wherever they are. */
function viewOf(t: TileInfo): View | null {
  const b = t.bounds;
  if (!b || b.length < 4 || b[2]! - b[0]! > 1.2) return null;
  const metres = Math.max((b[2]! - b[0]!) * 100_700, (b[3]! - b[1]!) * 110_700, 300);
  return view(`New in this year: ${t.id}`, (b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2, Math.min(17.2, Math.max(11, Math.log2((40_075_016 * 0.905 * 1100) / (512 * metres)))), 60, 20);
}

export async function audit(token: string, stage: HTMLElement, say: (line: string, done: number) => void) {
  mapboxgl.accessToken = token;
  say('Reading the five styles', 0);
  const styles = {} as Record<BasemapYear, Style>;
  for (const y of YEARS) styles[y] = await json<Style>(`https://api.mapbox.com/styles/v1/${BASEMAPS[y].slice('mapbox://styles/'.length)}?access_token=${token}`);
  const summaries = Object.fromEntries(YEARS.map((y) => [y, summarise(styles[y])]));
  const changes = Object.fromEntries(YEARS.slice(1).map((y, i) => [`${YEARS[i]} to ${y}`, compare(styles[YEARS[i]!], styles[y])]));
  const ids = [...new Set(YEARS.flatMap((y) => summaries[y]!.tilesets))];
  say('Reading the tilesets', 0.04);
  const tiles = await Promise.all(ids.map((id) => tileInfo(id, token)));

  const plan = YEARS.flatMap((year, i) => {
    const fresh = i ? changes[`${YEARS[i - 1]} to ${year}`]!.tilesetsAdded : [];
    const auto = fresh.map((id) => tiles.find((t) => t.id === id)).filter((t) => t != null).map(viewOf).filter((v) => v != null).slice(0, 6);
    return [...VIEWS[year], ...auto].map((v) => ({ ...v, year }));
  });

  const shots: Shot[] = [];
  for (const year of YEARS) {
    const mine = plan.filter((p) => p.year === year);
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;inset:0';
    stage.replaceChildren(box);
    const { name: _, year: __, ...first } = mine[0]!;
    const map = new mapboxgl.Map({ container: box, style: BASEMAPS[year], ...first, preserveDrawingBuffer: true, antialias: true, interactive: false, fadeDuration: 0 });
    let drawn = false;
    onFirstTile(map, () => { drawn = true; });
    for (const v of mine) {
      say(`${year}: ${v.name}`, 0.05 + (0.95 * shots.length) / plan.length);
      map.jumpTo({ center: v.center, zoom: v.zoom, pitch: v.pitch, bearing: v.bearing });
      const complete = await new Promise<boolean>((done) => {
        const timer = setTimeout(() => done(false), 40_000);
        map.once('idle', () => { clearTimeout(timer); done(true); });
        map.triggerRepaint();
      });
      if (!complete && !drawn) { map.remove(); throw new Error(`the ${year} basemap opened but drew nothing`); }
      const from = map.getCanvas(), to = document.createElement('canvas');
      to.width = Math.min(1600, from.width);
      to.height = Math.round((from.height * to.width) / from.width);
      to.getContext('2d')!.drawImage(from, 0, 0, to.width, to.height);
      shots.push({ ...v, image: to.toDataURL('image/jpeg', 0.82), complete });
    }
    map.remove();
  }
  stage.replaceChildren();
  say('Done', 1);
  return report({ made: new Date().toISOString(), summaries, changes, tiles, styles }, shots, token);
}
