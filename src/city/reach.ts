import { metres, type LngLat } from '../map/geo';
import type { City, Counts, Net } from './data';

/**
 * How long a trip by metro takes, door to door. A simple, stated model rather than a timetable:
 * streets are 1.3 times the straight line; up to 1.2 km is walked at 80 m a minute, anything further
 * is a bus or taxi (6 minutes to get going, then 22 km/h); 4 minutes for a train; 5 to change lines.
 */
const DETOUR = 1.3, WALK = 80, FAR = 1200, RIDE = 367, START = 6, WAIT = 4, CHANGE = 5;
export const access = (m: number) => (m * DETOUR <= FAR ? (m * DETOUR) / WALK : START + (m * DETOUR) / RIDE);
/** The same trip with no train at all: on foot if it is short, otherwise by bus, with a 12-minute start for the wait and the stops. */
const direct = (m: number) => (m * DETOUR <= FAR ? (m * DETOUR) / WALK : 12 + (m * DETOUR) / 300);

/** Where trips are measured to: Downtown, DIFC, the airport and the Marina. */
export const HUBS = ['burj-khalifa-dubai-mall', 'financial-centre', 'airport-terminal-3', 'dmcc'] as const;

export class Reach {
  /** For each network stage, each station's neighbours: [station, minutes, line]. */
  private links: [number, number, string][][][];

  constructor(readonly city: City) {
    const stageOf = (line: string) => (line === 'gold' ? 2 : line === 'blue' ? 1 : 0);
    this.links = ([0, 1, 2] as Net[]).map((net) => {
      const out: [number, number, string][][] = city.stations.map(() => []);
      for (const [a, b, m, line] of city.edges) if (stageOf(line) <= net) { out[a]!.push([b, m, line]); out[b]!.push([a, m, line]); }
      return out;
    });
  }

  /** Minutes from a place to every station, on the network of a given stage. Infinity where the metro doesn't go. */
  from(place: LngLat, net: Net): Float64Array {
    const { stations } = this.city, links = this.links[net]!, best = new Float64Array(stations.length).fill(Infinity);
    // State: a station, and the line you arrived on. Small enough for a plain scan instead of a heap.
    const cost = new Map<string, number>(), open: [number, number, string][] = [];
    // Entry stations: the four nearest on each network up to this one, so a new line can add a way in but never take one away.
    const far = stations.map((s) => metres(place, s.at)), near = new Set<number>();
    for (let k = 0; k <= net; k++) stations.map((_, i) => i).filter((i) => stations[i]!.stage <= k && this.links[k]![i]!.length).sort((p, q) => far[p]! - far[q]!).slice(0, 4).forEach((i) => near.add(i));
    for (const i of near) open.push([access(far[i]!) + WAIT, i, '']);
    while (open.length) {
      let k = 0;
      for (let j = 1; j < open.length; j++) if (open[j]![0] < open[k]![0]) k = j;
      const [t, i, line] = open.splice(k, 1)[0]!, key = `${i}|${line}`;
      if (cost.has(key)) continue;
      cost.set(key, t);
      if (t < best[i]!) best[i] = t;
      for (const [j, m, via] of links[i]!) {
        const next = t + m + (line && via !== line ? CHANGE : 0);
        if (!cost.has(`${j}|${via}`)) open.push([next, j, via]);
      }
    }
    return best;
  }

  /** Minutes between two places: the faster of the metro and going straight there. */
  between(a: LngLat, b: LngLat, net: Net) {
    const { stations } = this.city, t = this.from(a, net);
    let best = direct(metres(a, b));
    for (let i = 0; i < stations.length; i++) if (t[i]! < best) best = Math.min(best, t[i]! + access(metres(stations[i]!.at, b)));
    return Math.round(best);
  }

  /** The average trip from a place to the four hubs, in minutes, at each stage of the network. */
  toHubs(place: LngLat): [number, number, number] {
    const hubs = HUBS.map((id) => this.city.stations.find((s) => s.id === id)!.at);
    return ([0, 1, 2] as Net[]).map((net) => hubs.reduce((sum, h) => sum + this.between(place, h, net), 0) / hubs.length) as [number, number, number];
  }
  /** Stations a place reaches within so many minutes, and everything within 800 m of them. */
  within(place: LngLat, net: Net, minutes: number) {
    const t = this.from(place, net), stations: number[] = [], places: Counts = [0, 0, 0, 0, 0];
    t.forEach((m, i) => {
      if (m > minutes) return;
      stations.push(i);
      this.city.stations[i]!.places.forEach((n, g) => (places[g]! += n));
    });
    return { stations, places, minutes: t };
  }

  /** The nearest station on the network of a stage, and how far it is in a straight line. */
  nearest(place: LngLat, net: Net) {
    let best = -1, far = Infinity;
    this.city.stations.forEach((s, i) => { const d = metres(place, s.at); if (s.stage <= net && this.links[net]![i]!.length && d < far) { far = d; best = i; } });
    return { station: this.city.stations[best]!, metres: far };
  }
}
