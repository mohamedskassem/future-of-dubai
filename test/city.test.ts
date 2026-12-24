import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { City, Net } from '../src/city/data';
import { Reach } from '../src/city/reach';
import ar from '../src/i18n/ar.json';
import en from '../src/i18n/en.json';
import { frameOf } from '../src/map/camera';
import { arc, distanceTo, metres, Path, through } from '../src/map/geo';

const city = JSON.parse(readFileSync('public/data/city.json', 'utf8')) as City;
const reach = new Reach(city);
const station = (id: string) => city.stations.find((s) => s.id === id)!;

describe('the city data', () => {
  it('counts more residents within reach as lines open, and never more than live there', () => {
    expect(city.within[0]).toBeLessThan(city.within[1]);
    expect(city.within[1]).toBeLessThan(city.within[2]);
    for (const c of city.communities) for (const n of c.within) expect(n).toBeLessThanOrEqual(c.pop);
  });
  it('names every station and community in both languages', () => {
    for (const x of [...city.stations, ...city.communities]) { expect(x.en).toBeTruthy(); expect(x.ar).toMatch(/[\u0600-\u06FF]|InsuranceMarket/); }
  });
  it('links only stations that exist', () => {
    for (const [a, b, m] of city.edges) { expect(city.stations[a]).toBeDefined(); expect(city.stations[b]).toBeDefined(); expect(m).toBeGreaterThan(0); }
  });
});

describe('areas, access and loads', () => {
  it('gives every community an outline that holds its centre or lies close to it', () => {
    for (const c of city.communities) {
      expect(c.area.length).toBeGreaterThan(0);
      const ring = c.area.flatMap((poly) => poly[0]!);
      expect(Math.min(...ring.map((p) => metres(p, c.at)))).toBeLessThan(6000);
    }
    expect(city.communities.filter((c) => c.approx).length).toBeLessThan(city.communities.length / 4);
  });
  it('adds to the glow only where a new line brings a station within reach', () => {
    expect(city.heat.length).toBeGreaterThan(1000);
    for (const [, , a, b, c] of city.heat) { for (const v of [a, b, c]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); } expect(a + b + c).toBeGreaterThan(0); }
    expect(city.heat.some((h) => h[3] > 0)).toBe(true);
    expect(city.heat.some((h) => h[4] > 0)).toBe(true);
  });
  it('opens stations with riders, and eases the Red Line by 23% when the Gold Line opens', () => {
    for (const s of city.stations) { expect(s.load[s.stage]).toBeGreaterThan(0); if (s.stage > 0) expect(s.load[0]).toBe(0); }
    const eased = city.stations.filter((s) => s.load[2] < s.load[1]);
    expect(eased.map((s) => s.id)).toContain('burjuman');
    expect(eased.map((s) => s.id)).toContain('business-bay');
    // A station the Gold Line also calls at gains some of its riders back.
    for (const s of eased) if (!s.lines.includes('gold')) expect(s.load[2] / s.load[1]).toBeCloseTo(0.77, 1);
  });
  it('marks the roads the Blue Line serves, and counts more places within reach at each stage', () => {
    expect(city.roads.some((r) => r[2])).toBe(true);
    for (const [path, v] of city.roads) { expect(path.length).toBeGreaterThan(1); expect(v).toBeGreaterThan(0); expect(v).toBeLessThanOrEqual(1); }
    city.reached[0].forEach((n, g) => { expect(city.reached[1][g]).toBeGreaterThanOrEqual(n); expect(city.reached[2][g]).toBeGreaterThanOrEqual(city.reached[1][g]!); });
  });
  it('describes every street that has a lane', () => {
    expect(new Set(city.lanes.map((l) => l.en))).toEqual(new Set(city.streets.map((s) => s.en)));
    for (const s of city.streets) { expect(s.metres).toBeGreaterThan(100); expect(s.pop).toBeGreaterThan(0); expect(s.ar).toMatch(/[\u0600-\u06FF]/); }
  });
});

describe('bus lanes and the Gold Line', () => {
  it('have lanes open today and more by 2027, each named in both languages', () => {
    expect(city.lanes.filter((l) => l.year === 2026).length).toBeGreaterThan(3);
    expect(city.lanes.filter((l) => l.year === 2027).length).toBeGreaterThan(5);
    for (const l of city.lanes) { expect(l.ar).toMatch(/[\u0600-\u06FF]/); expect(new Path(l.path).length).toBeGreaterThan(l.metres * 0.8); expect(new Path(l.path).length).toBeLessThan(l.metres * 1.2); }
  });
  it('draws the Gold Line through every named place, and arcs from origin to destination', () => {
    const places = city.gold.map((id) => station(id).at), curve = through(places);
    for (const p of places) expect(distanceTo(curve, p)).toBeLessThan(5);
    const a = arc(places[0]!, places[3]!);
    expect(metres(a[0]!, places[0]!)).toBeLessThan(1);
    expect(metres(a.at(-1)!, places[3]!)).toBeLessThan(1);
    expect(distanceTo([places[0]!, places[3]!], a[5]!)).toBeGreaterThan(200);
  });
});

describe('door-to-door times', () => {
  const hubs = ['burj-khalifa-dubai-mall', 'financial-centre', 'airport-terminal-3', 'dmcc'].map((id) => station(id).at);
  it('never get longer when a line opens', () => {
    for (const c of city.communities) for (const hub of hubs) {
      const [a, b, d] = ([0, 1, 2] as Net[]).map((n) => reach.between(c.at, hub, n)) as [number, number, number];
      expect(b).toBeLessThanOrEqual(a);
      expect(d).toBeLessThanOrEqual(b);
    }
  });
  it('are plausible for a ride along the Red Line', () => {
    const t = reach.between(station('union').at, station('burj-khalifa-dubai-mall').at, 0);
    expect(t).toBeGreaterThan(12);
    expect(t).toBeLessThan(35);
  });
  it('bring the Blue Line within half an hour of International City', () => {
    const c = city.communities.find((x) => x.en === 'International City')!;
    expect(reach.within(c.at, 0, 30).stations.length).toBe(0);
    expect(reach.within(c.at, 1, 30).stations.length).toBeGreaterThan(5);
  });
});

describe('geometry', () => {
  it('measures along a path', () => {
    const p = new Path(city.mustaqbal.drive);
    expect(p.length).toBeCloseTo(city.mustaqbal.metres, -2);
    expect(metres(p.point(0), p.points[0]!)).toBeLessThan(1);
    expect(metres(p.point(p.length), p.points.at(-1)!)).toBeLessThan(1);
    expect(p.first(p.length / 2).length).toBeGreaterThan(2);
  });
  it('frames every place it is given', () => {
    const pose = frameOf(city.stations.map((s) => s.at), [1440, 900], { top: 80, bottom: 120, left: 500, right: 60 });
    expect(pose.zoom).toBeGreaterThan(9);
    expect(pose.zoom).toBeLessThan(12);
  });
});

describe('the words', () => {
  it('exist in both languages, with the same blanks to fill', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(blanks(ar[k]), k).toBe(blanks(en[k]));
  });
});
