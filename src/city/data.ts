import type { LngLat } from '../map/geo';
import type { BasemapYear } from '../map/styles';

/** The metro at three moments: today, with the Blue Line, and with the Gold Line. */
export type Net = 0 | 1 | 2;
export const netOf = (year: BasemapYear): Net => (year >= 2032 ? 2 : year >= 2029 ? 1 : 0);
export const LINES = ['red', 'green', 'blue', 'gold'] as const;
export type Line = (typeof LINES)[number];
export const GROUPS = ['parks', 'schools', 'health', 'leisure', 'work'] as const;
export type Group = (typeof GROUPS)[number];
/** Five counts, in the order of GROUPS. */
export type Counts = [number, number, number, number, number];

export interface Station {
  id: string; en: string; ar: string; at: LngLat; lines: Line[]; stage: Net;
  /** A place named in the Gold Line announcement, standing in for a station whose position is not published. */
  approx?: boolean;
  /** Residents within 800 m. */
  pop: number;
  /** Places within 800 m that no earlier or nearer station already claims. */
  places: Counts;
  /** Riders a day at each stage of the network. Illustrative. */
  load: [number, number, number];
}
export interface Community {
  id: number; en: string; ar: string; aka?: string; pop: number; at: LngLat;
  /** Residents within 800 m of a station, at each stage of the network. */
  within: [number, number, number];
  /** Places within a 15-minute walk of the middle of the community. */
  walk: Counts;
  /** The community's outline: polygons, each a list of rings. */
  area: LngLat[][][];
  /** True where the open map has no outline for it and the area is an estimate. */
  approx?: boolean;
}
type Rings = LngLat[][][];
export interface City {
  source: string;
  residents: number;
  within: [number, number, number];
  stations: Station[];
  /** Station index, station index, minutes on the train, line. */
  edges: [number, number, number, Line][];
  lines: Record<Exclude<Line, 'gold'>, LngLat[][]>;
  /** Ground within 800 m of a station today, then what each new line adds. */
  catch: [Rings, Rings, Rings];
  new: Record<'blue' | 'gold', { residents: number; places: Counts; communities: number[]; dots?: [number, number, number][] }>;
  gold: string[];
  communities: Community[];
  mustaqbal: { drive: LngLat[]; metres: number };
  /** Dedicated bus and taxi lanes, one entry for each stretch. `cut` is RTA's expected fall in peak bus time, in percent. */
  lanes: { en: string; ar: string; year: number; metres: number; cut?: number; path: LngLat[] }[];
  /** The same lanes street by street, with the residents and places within 400 m of them. */
  streets: { en: string; ar: string; years: number[]; metres: number; cut?: number; pop: number; places: Counts }[];
  /** Residents who can walk to a station, on a 250 m grid: place, weight today, then what each new line adds (0 to 100). */
  heat: [number, number, number, number, number][];
  /** Main roads: path, an illustrative load from 0 to 1, and 1 where the Blue Line serves the road. */
  roads: [LngLat[], number, number][];
  /** Places within 800 m of a station at each stage, in the order of GROUPS. */
  reached: [Counts, Counts, Counts];
}

/** The single-file build carries its data inside the page. */
export async function load<T>(name: string): Promise<T> {
  const inside = document.getElementById(`data-${name}`);
  if (inside) return JSON.parse(inside.textContent!) as T;
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`);
  if (!res.ok) throw new Error(`${name} failed to load (${res.status})`);
  return (await res.json()) as T;
}
