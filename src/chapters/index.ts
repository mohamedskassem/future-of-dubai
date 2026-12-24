import type { Counts, Net, Station } from '../city/data';
import { GROUPS } from '../city/data';
import type { Key } from '../i18n';
import { distanceTo, metres, Path, type LngLat } from '../map/geo';
import { BLUE, GOLD, LIGHT, SMALL, YOU } from '../map/overlays';
import { HUBS as HUB_IDS } from '../city/reach';
import type { Pose } from '../map/stage';
import type { Beat, Chapter, Label, Tour } from '../tour';
import { bars, ranges, squares } from '../ui/charts';

/** Where each project is. The street and district positions are approximate; stations come from the open map. */
const STREET: LngLat = [55.2844, 25.2146], NAIF: LngLat = [55.3074, 25.274];
/** Where the roads the Blue Line serves cross: Mirdif, Al Warqa'a and International City. */
const ROADS: LngLat = [55.3898, 25.2035];
/** Places the 2029 basemap was drawn for, with a camera for each. */
const SPOTS: { id: string; say: Key; station: string; pose: Pose }[] = [
  { id: 'emaar', say: 'spot.emaar', station: 'emaar-properties', pose: { center: [55.3593284, 25.1909908], zoom: 16.6, pitch: 68, bearing: -30 } },
  { id: 'creek', say: 'spot.creek', station: 'creek', pose: { center: [55.346, 25.2137], zoom: 15.6, pitch: 66, bearing: 127 } },
  { id: 'festival', say: 'spot.festival', station: 'dubai-festival-city', pose: { center: [55.3534339, 25.2090063], zoom: 16.6, pitch: 68, bearing: 30 } },
  { id: 'ic1', say: 'spot.ic1', station: 'international-city-1', pose: { center: [55.4108605, 25.1619409], zoom: 16.4, pitch: 64, bearing: 20 } },
];
const HUBS = (['hub.downtown', 'hub.difc', 'hub.airport', 'hub.marina'] as Key[]).map((key, i) => [key, HUB_IDS[i]!] as [Key, string]);
/** One trip to work and one home, on 250 working days. */
const TRIPS = 500;

const station = (t: Tour, id: string) => t.city.stations.find((s) => s.id === id)!;
const community = (t: Tour, id: number) => t.city.communities.find((c) => c.id === id)!;
const everywhere = (t: Tour) => t.fit(t.city.stations.filter((s) => s.id !== 'expo-city-dubai' && s.id !== 'jumeirah-golf-estates').map((s) => s.at));
const tilted = (p: Pose, pitch: number, bearing = 0): Pose => ({ ...p, pitch, bearing });
const named = (t: Tour, ids: string[], cls = 'name'): Label[] => ids.map((id) => ({ id: `s-${id}`, at: station(t, id).at, html: (x) => `<b>${x.name(station(x, id))}</b>`, cls }));
const project = (id: string, at: LngLat, year: number, key: Key, cls: string): Label => ({ id, at, html: (t) => `<i></i><span><b>${t.hud.year(year)}</b> ${t.hud.t(key)}</span>`, cls: `proj ${cls}` });
const pc = (t: Tour, share: number) => t.hud.t('pc', { n: Math.round(share * 100) });
const thousands = (t: Tour, n: number) => t.hud.n(Math.round(n / 1000) * 1000);
const share = (t: Tour, net: Net) => t.city.within[net] / t.city.residents;
const street = (t: Tour, zoom = 14.9): Pose => ({ ...t.fit(t.city.mustaqbal.drive, zoom), pitch: 52, bearing: 40 });

/** Bars for the communities a line brings within reach, with the rest counted in one line. */
function gains(t: Tour, line: 'blue' | 'gold', net: Net) {
  const tone = line, list = t.city.new[line].communities.map((id) => community(t, id)).map((c) => ({ c, gain: c.within[net] - c.within[net - 1]! })).sort((a, b) => b.gain - a.gain);
  const top = list.slice(0, 6), rest = list.length - top.length;
  return bars(top.map(({ c, gain }) => ({ id: String(c.id), name: t.name(c), value: gain, label: thousands(t, gain), tone }))) + (rest > 0 ? `<p class="rest">${t.hud.t('and.more', { n: rest })}</p>` : '');
}
/** Picks communities out on the map, and names the one a chart row points at. */
const pointAt = (ids: (t: Tour) => number[], colour: string) => (id: string | null, t: Tour) => {
  t.overlays.highlight(id ? [Number(id)] : ids(t), colour);
  t.hud.untag('c-');
  if (id) { const c = community(t, Number(id)); t.hud.tag(`c-${id}`, c.at, () => `<b>${t.name(c)}</b>`, 'name'); }
};
const places = (t: Tour, counts: Counts, ids = false) => bars(GROUPS.map((g, i) => ({ id: ids ? `g${i}` : undefined, name: t.hud.t(`group.${g}`), value: counts[i]!, label: t.hud.n(counts[i]!) })));
const farFromRail = (t: Tour) => t.city.communities.filter((c) => c.within[0] / c.pop < 0.05).slice(0, 6);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const km = (metres: number) => Math.max(0.1, Math.round(metres / 100) / 10);
/** A short list of facts: a figure, then what it counts. */
const facts = (rows: ([string, string] | null)[], wide = true) => `<ul class="facts${wide ? ' wide' : ''}">${rows.filter((r) => r).map((r) => `<li><b>${r![0]}</b> ${r![1]}</li>`).join('')}</ul>`;
/** A name on the map for every project a visitor can open. */
const projectLabels = (t: Tour): Label[] => t.chapters.filter((c) => c.project).map((c) => project(`p-${c.id}`, c.project!.at(t), c.year!, c.stop, c.id === 'mustaqbal' ? 'down' : c.id === 'bus' ? 'up' : ''));
const byLoad = (t: Tour) => [...t.city.stations].sort((a, b) => b.load[0] - a.load[0]);
/** The old centre, where most of today's riders board, seen from the south-west. */
const core = (t: Tour): Pose => ({ ...t.fit(t.city.stations.filter((s) => s.stage === 0 && metres(s.at, station(t, 'burjuman').at) < 7500).map((s) => s.at)), pitch: 54, bearing: -28 });
/** The busiest stations today that are far enough apart to name on the map. */
const busiest = (t: Tour) => byLoad(t).reduce<Station[]>((out, s) => (out.length < 3 && out.every((o) => metres(o.at, s.at) > 1800) ? [...out, s] : out), []);

const ease = (u: number) => u * u * (3 - 2 * u);
/** A camera that glides back and forth along a street, slowly enough to be felt more than seen. */
const glide = (path: (t: Tour) => LngLat[], middle: number, reach: number, period: number, zoom: number, pitch: number, bearing: number) => (t: Tour, seconds: number): Pose => {
  const p = new Path(path(t));
  return { center: p.point(p.length * middle + reach * Math.sin((seconds / period) * 2 * Math.PI)), zoom, pitch, bearing: bearing + 3 * Math.sin((seconds / (period * 1.4)) * 2 * Math.PI) };
};
/** Names the two years on either side of the divider. */
const divide = (t: Tour, say: Key, before = 2026, after = 2027) => { const d = t.stage.divider; d.dataset.before = t.hud.year(before); d.dataset.after = t.hud.year(after); d.setAttribute('aria-label', t.hud.t(say)); };
/** Trips from one place to the four destinations, as arcs and names. */
const trips = (t: Tour, from: LngLat, tone: string, hubs = HUBS) => t.overlays.arcs(hubs.map(([, id]) => ({ from, to: station(t, id).at, tone, w: 2.2 })));
const hubNames = (t: Tour, hubs = HUBS): Label[] => hubs.map(([key, id]) => ({ id: `h-${id}`, at: station(t, id).at, html: (x: Tour) => `<b>${x.hud.t(key)}</b>` }));

const overStreet = glide((t) => t.city.mustaqbal.drive, 0.5, 150, 110, 16.2, 58, 40);

let spot = 0;

const today: Beat[] = [
  {
    say: 'intro.say', more: 'intro.more', next: 'start', view: everywhere, seconds: 0.01, layers: { lines: 1, stations: 1 },
    actions: (t) => [{ label: t.hud.t('explore'), quiet: true, run: () => t.explore() }],
  },
  {
    figure: (t) => pc(t, share(t, 0)), say: 'today.say', more: 'today.more', status: 'calculated', view: everywhere, layers: { heat: 1, lines: 0.8, stations: 0.8, dim: 0.3 },
  },
  {
    say: 'far.say', more: 'far.more', status: 'calculated', view: everywhere, layers: { lines: 0.7, stations: 0.8, areas: 1, nodes: 1, 'nodes-on': 1 },
    chart: (t) => bars(farFromRail(t).map((c) => ({ id: String(c.id), name: t.name(c), value: c.pop, label: thousands(t, c.pop) }))),
    play: (_, t) => t.overlays.highlight(farFromRail(t).map((c) => c.id), LIGHT, false),
    point: (id, t) => t.overlays.highlight(id ? [Number(id)] : farFromRail(t).map((c) => c.id), LIGHT, false),
  },
  {
    // Riders as pillars and the main roads in red: where the city's movement presses hardest today.
    figure: (t) => t.hud.n(754_000), say: 'press.say', more: 'press.more', status: 'illustrative', view: core, layers: { pillars: 1, ways: 1, lines: 0.5, dim: 0.45 },
    labels: (t) => named(t, busiest(t).map((s) => s.id)),
  },
  {
    say: 'projects.say', more: 'projects.more', status: 'official', net: 2, view: everywhere, layers: { lines: 1, stations: 1, lanes: 1 }, labels: projectLabels,
    // The lanes due by 2027 are shown here too, a year ahead of the map underneath.
    play: (_, t) => { t.overlays.year = 2027; },
  },
];

const mustaqbal: Beat[] = [
  {
    year: 2026, figure: (t) => t.hud.t('min', { n: 13 }), say: 'street.say', more: 'street.more', status: 'official', view: (t) => street(t), layers: { route: 1, lines: 0.5, stations: 0.8 },
    // What the rebuilt street can carry, in RTA's figures.
    chart: (t) => bars([{ name: t.hud.year(2026), value: 6600, label: t.hud.t('vph', { n: t.hud.n(6600) }) }, { name: t.hud.year(2027), value: 8800, label: t.hud.t('vph', { n: t.hud.n(8800) }), tone: 'red' }]),
    labels: (t) => named(t, ['world-trade-centre', 'emirates-towers', 'financial-centre']),
    play: (_, t) => t.overlays.route(t.city.mustaqbal.drive),
  },
  {
    year: 2026, beside: 2027, say: 'swipe.say', more: 'swipe.more', status: 'official', values: (t) => ({ a: t.hud.year(2026), b: t.hud.year(2027) }), view: (t) => overStreet(t, 0), drift: overStreet, layers: {},
    play: (_, t) => divide(t, 'swipe.say'),
  },
  {
    figure: (t) => t.hud.t('min', { n: 6 }), say: 'race.say', more: 'race.more', status: 'official', view: (t) => street(t), layers: { route: 1, movers: 1, dim: 0.5 },
    chart: (t) => bars([{ name: t.hud.year(2026), value: 13, label: t.hud.t('min', { n: 13 }) }, { name: t.hud.year(2027), value: 6, label: t.hud.t('min', { n: 6 }), tone: 'red' }]),
    play: async (run, t) => {
      const path = new Path(t.city.mustaqbal.drive), at = { old: 0, new: 0 };
      t.overlays.route(path.points);
      t.hud.tag('old', () => path.point(at.old * path.length), () => `<b>${t.hud.year(2026)}</b>`, 'name low');
      t.hud.tag('new', () => path.point(at.new * path.length), () => `<b>${t.hud.year(2027)}</b>`, 'name');
      // One second for each minute: thirteen for the street as it is, six for the street as planned.
      do {
        await run.tween(13, (u) => { at.old = u; at.new = Math.min(1, (u * 13) / 6); t.overlays.movers([{ at: path.point(at.old * path.length), tone: 'old' }, { at: path.point(at.new * path.length), tone: 'new' }]); });
        await run.wait(2.5);
      } while (run.alive && !run.calm);
    },
  },
  {
    figure: (t) => t.hud.t('hours', { n: Math.round((7 * TRIPS) / 60) }), say: 'back.say', more: 'back.more', status: 'calculated', view: (t) => tilted(street(t, 14.6), 60, 60), layers: { route: 0.9 },
    chart: (t) => squares(Math.round((7 * TRIPS) / 60), t.hud.t('back.squares')) + `<p class="rest">${t.hud.t('back.squares')}</p>`,
    play: (_, t) => t.overlays.route(t.city.mustaqbal.drive),
  },
];

const partsOf = (t: Tour, en: string) => t.city.lanes.filter((l) => l.en === en);
const longest = (t: Tour, en: string) => [...partsOf(t, en)].sort((a, b) => b.metres - a.metres)[0]!;
const satwa = (t: Tour) => longest(t, 'Al Satwa Road').path;
const lanePoints = (t: Tour) => t.city.lanes.flatMap((l) => l.path);
/** Streets with a time saving RTA has published, largest first. */
const cuts = (t: Tour) => t.city.streets.filter((s) => s.cut).sort((a, b) => b.cut! - a.cut!);
/** Metro stations open today within 400 m of a street's lanes. */
const beside = (t: Tour, en: string) => t.city.stations.filter((s) => s.stage === 0 && !s.approx && partsOf(t, en).some((l) => distanceTo(l.path, s.at) <= 400));
const streetName = (t: Tour, en: string): Label => { const l = longest(t, en), p = new Path(l.path); return { id: `l-${en}`, at: p.point(p.length / 2), html: (x) => `<b>${x.name(l)}</b>` }; };
/** A street's name short enough for a button. */
const brief = (name: string) => name.replace(' Al Jaber Al Sabah', '').replace(' الجابر الصباح', '').replace(/ (Street|Road)$/, '').replace(/^شارع /, '');
// About nine pixels a second at its quickest: enough to feel the street pass under the camera.
const overSatwa = glide(satwa, 0.45, 70, 100, 17.2, 60, 33);
const busLayers = { lanes: 1, lines: 0.5, stations: 0.7, dim: 0.4 };
/** The street on show in the street-by-street step. */
let lane = 0;
const chosen = (t: Tour) => t.city.streets[lane]!;

const bus: Beat[] = [
  {
    figure: (t) => t.hud.t('km', { n: 20.6 }), say: 'bus.say', more: 'bus.more', status: 'official', view: (t) => t.fit(lanePoints(t)), layers: busLayers,
    chart: (t) => bars([{ name: t.hud.t('bus.before'), value: 6.1, label: t.hud.t('km', { n: 6.1 }) }, { name: t.hud.t('bus.after', { year: t.hud.year(2027) }), value: 20.6, label: t.hud.t('km', { n: 20.6 }), tone: 'red' }]),
    labels: (t) => ['Al Satwa Road', 'Khalid Bin Al Waleed Street', 'Naif Road', 'Al Nahda Street'].map((en) => streetName(t, en)),
  },
  {
    figure: (t) => pc(t, cuts(t)[0]!.cut! / 100), say: 'bus.cut.say', more: 'bus.cut.more', values: (t) => ({ street: t.name(cuts(t)[0]!) }), status: 'projection', view: (t) => t.fit(lanePoints(t)), layers: busLayers,
    chart: (t) => bars(cuts(t).map((l) => ({ id: l.en, name: t.name(l), value: l.cut!, label: pc(t, l.cut! / 100), tone: 'red' as const })), 100),
    point: (id, t) => { t.overlays.lane(id); t.hud.untag('l-'); if (id) { const l = streetName(t, id); t.hud.tag(l.id, l.at, () => l.html(t), 'name'); } },
  },
  {
    // Street by street: where the lane is, who lives beside it, and how much quicker the bus gets.
    say: 'bus.street.say', values: (t) => ({ street: t.name(chosen(t)), year: t.hud.year(2027) }), status: 'calculated',
    more: (t) => (chosen(t).years.length > 1 ? 'bus.part' : chosen(t).years[0] === 2026 ? 'bus.open' : 'bus.due'),
    view: (t) => ({ ...t.fit(partsOf(t, chosen(t).en).flatMap((l) => l.path), 15.2), pitch: 46, bearing: -14 }), seconds: 2.2,
    layers: { lanes: 1, lines: 0.5, stations: 0.9, movers: 1, dim: 0.35 },
    tabs: (t) => t.city.streets.map((s, i) => ({ label: brief(t.name(s)), on: i === lane, run: () => { lane = i; t.go(...t.at); } })),
    chart: (t) => {
      const s = chosen(t), near = beside(t, s.en);
      return facts([
        [t.hud.t('km', { n: km(s.metres) }), t.hud.t('bus.f.km')], s.cut ? [pc(t, s.cut / 100), t.hud.t('bus.f.cut')] : null, [thousands(t, s.pop), t.hud.t('bus.f.pop')],
        [t.hud.n(sum(s.places)), t.hud.t('bus.f.places')], near.length ? [t.hud.n(near.length), `${t.hud.t('bus.f.metro')}: ${near.map((x) => t.name(x)).join(t.lang === 'ar' ? '، ' : ', ')}`] : null,
      ]);
    },
    labels: (t) => [streetName(t, chosen(t).en), ...named(t, beside(t, chosen(t).en).map((s) => s.id), 'name low')],
    play: async (run, t) => {
      const s = chosen(t);
      t.overlays.lane(s.en);
      if (!s.cut) return;
      // Two buses on the same street: one at today's rush-hour pace, one with the lane to itself.
      const path = new Path(longest(t, s.en).path), at = { old: 0, new: 0 }, pace = 1 - s.cut / 100;
      t.hud.tag('old', () => path.point(at.old * path.length), () => `<b>${t.hud.year(2026)}</b>`, 'name low');
      t.hud.tag('new', () => path.point(at.new * path.length), () => `<b>${t.hud.year(2027)}</b>`, 'name');
      do {
        await run.tween(10, (u) => { at.old = u; at.new = Math.min(1, u / pace); t.overlays.movers([{ at: path.point(at.old * path.length), tone: 'old' }, { at: path.point(at.new * path.length), tone: 'new' }]); });
        await run.wait(2);
      } while (run.alive && !run.calm);
    },
  },
  {
    year: 2026, beside: 2027, say: 'bus.swipe.say', more: 'bus.swipe.more', values: (t) => ({ b: t.hud.year(2027) }), status: 'official', layers: {},
    view: (t) => overSatwa(t, 0), drift: overSatwa, play: (_, t) => divide(t, 'bus.swipe.say'),
  },
];

/** Every place the Blue Line newly reaches, tied to its nearest Blue Line station: the station is the origin, the place the destination. */
const around = (t: Tour) => (t.city.new.blue.dots ?? []).map(([lng, lat, g]) => { const to: LngLat = [lng, lat]; return { from: blueStations(t).map((s) => s.at).sort((a, b) => metres(a, to) - metres(b, to))[0]!, to, g, tone: 'blue' }; });
const blueStations = (t: Tour) => t.city.stations.filter((s) => s.lines.includes('blue'));
const example = (t: Tour) => t.city.communities.find((c) => c.en === 'International City')!;
const within30 = (t: Tour, at: LngLat, net: Net) => t.reach.within(at, net, 30);

const blue: Beat[] = [
  {
    figure: (t) => t.hud.t('stations', { n: 14 }), say: 'blue.say', more: 'blue.more', status: 'official', view: (t) => t.fit(blueStations(t).map((s) => s.at)), layers: { lines: 1, stations: 1 },
    labels: (t) => named(t, ['creek', 'centrepoint', 'international-city-1', 'academic-city']),
    play: (run, t) => { void run.tween(3.2, (u) => t.overlays.trim('blue', u * u * (3 - 2 * u))); },
  },
  {
    // The same ground in two years: on one side today's glow, on the other what the Blue Line adds in blue.
    year: 2026, beside: 2029, pin: 0, net: 1, figure: (t) => thousands(t, t.city.new.blue.residents), say: 'blue.catch.say', more: 'blue.catch.more', values: (t) => ({ a: pc(t, share(t, 0)), b: pc(t, share(t, 1)) }), status: 'calculated',
    view: (t) => t.fit(blueStations(t).map((s) => s.at)), layers: { heat: 1, lines: 0.9, stations: 0.8, dim: 0.3 }, play: (_, t) => divide(t, 'blue.catch.say', 2026, 2029),
  },
  {
    say: 'blue.com.say', more: 'blue.com.more', values: (t) => ({ n: t.city.new.blue.communities.length }), status: 'calculated', view: (t) => t.fit(blueStations(t).map((s) => s.at)),
    layers: { lines: 1, stations: 0.8, areas: 1, nodes: 1, 'nodes-on': 1 }, chart: (t) => gains(t, 'blue', 1),
    play: (_, t) => t.overlays.highlight(t.city.new.blue.communities, BLUE), point: pointAt((t) => t.city.new.blue.communities, BLUE),
  },
  {
    say: 'blue.places.say', more: 'blue.places.more', status: 'calculated', view: (t) => t.fit(blueStations(t).map((s) => s.at)), layers: { lines: 1, stations: 1, dots: 1, arcs: 1, dim: 0.5 },
    // Each place is tied to its nearest Blue Line station: the station is the origin, the place the destination.
    play: (run, t) => { void run.tween(1.6, (u) => t.overlays.arcs(around(t), ease(u))); },
    chart: (t) => places(t, t.city.new.blue.places, true), point: (id, t) => t.overlays.places(id ? Number(id.slice(1)) : null),
  },
  {
    // The roads beside the line, drawn by their load. When the line opens they thin by RTA's 20%, and the pale edge is what they carried.
    figure: (t) => pc(t, 0.2), say: 'blue.road.say', more: 'blue.road.more', status: 'projection', net: 0, view: (t) => ({ ...t.fit(t.city.roads.filter((r) => r[2]).flatMap((r) => r[0]).filter((p) => metres(p, ROADS) < 3600)), pitch: 34, bearing: 8 }),
    layers: { ways: 0.7, roads: 1, lines: 0.9, stations: 0.7, dim: 0.45 },
    chart: (t) => bars([{ name: t.hud.year(2026), value: 100, label: t.hud.t('road.now') }, { name: t.hud.year(2029), value: 80, label: t.hud.t('road.then'), tone: 'red' }], 100),
    play: async (run, t) => { t.overlays.served(true); await run.wait(1.6); if (!run.alive) return; t.overlays.net = 1; if (run.calm) t.overlays.settle(); },
  },
  {
    say: 'blue.stops.say', more: () => SPOTS[spot]!.say, status: 'official', view: () => SPOTS[spot]!.pose, layers: { lines: 1, stations: 1, ring: 1 },
    actions: (t) => SPOTS.map((s, i) => ({ label: t.name(station(t, s.station)), on: i === spot, run: () => { spot = i; t.go(...t.at); } })),
    labels: (t) => named(t, [SPOTS[spot]!.station]),
    play: (_, t) => t.overlays.ring(station(t, SPOTS[spot]!.station).at),
  },
  {
    figure: (t) => t.hud.t('change', { a: within30(t, example(t).at, 0).stations.length, b: within30(t, example(t).at, 1).stations.length }), say: 'blue.reach.say', more: 'blue.reach.more', status: 'illustrative',
    values: (t) => ({ name: t.name(example(t)) }), layers: { lines: 1, stations: 0.8, reach: 1, arcs: 1, nodes: 0.4, 'nodes-on': 1, dim: 0.5 },
    view: (t) => t.fit([example(t).at, ...within30(t, example(t).at, 1).stations.map((i) => t.city.stations[i]!.at), ...HUBS.slice(0, 3).map(([, id]) => station(t, id).at)]),
    chart: (t) => ranges(HUBS.slice(0, 3).map(([key, id]) => { const v = [0, 1].map((n) => t.reach.between(example(t).at, station(t, id).at, n as Net)); return { name: t.hud.t(key), values: v, label: v[0] === v[1] ? t.hud.t('min', { n: v[0]! }) : t.hud.t('change', { a: v[0]!, b: () => t.hud.t('min', { n: v[1]! }) }) }; }), [t.hud.year(2026), t.hud.year(2029)]),
    labels: (t) => [{ id: 'c-home', at: example(t).at, html: (x) => `<b>${x.name(example(x))}</b>` }, ...hubNames(t, HUBS.slice(0, 3))],
    play: (_, t) => { const r = within30(t, example(t).at, 1); t.overlays.highlight([example(t).id], YOU); trips(t, example(t).at, 'you', HUBS.slice(0, 3)); t.overlays.reach(r.stations.map((i) => ({ at: t.city.stations[i]!.at, a: 0.2 + 0.4 * (1 - r.minutes[i]! / 30) })), BLUE); },
  },
];

const goldPlaces = (t: Tour) => t.city.gold.map((id) => station(t, id));

/** Red Line stations the Gold Line takes riders from. */
const eased = (t: Tour) => t.city.stations.filter((s) => s.load[2] < s.load[1]);

const gold: Beat[] = [
  {
    figure: (t) => t.hud.t('stations', { n: 18 }), say: 'gold.say', more: 'gold.more', status: 'official', view: (t) => t.fit(goldPlaces(t).map((s) => s.at)), layers: { lines: 0.8, stations: 1 },
    labels: (t) => named(t, ['al-ghubaiba', 'gold-city-walk', 'gold-meydan', 'gold-barsha-south', 'jumeirah-golf-estates']),
    play: (run, t) => { void run.tween(3.6, (u) => t.overlays.trim('gold', ease(u))); },
  },
  {
    // Riders a day as pillars along the Red Line. When the Gold Line opens the red ones drop, and the pale cap is what they carried.
    figure: (t) => pc(t, 0.23), say: 'gold.links.say', more: 'gold.links.more', status: 'projection', net: 1,
    view: (t) => ({ ...t.fit(eased(t).map((s) => s.at), 12.6), pitch: 56, bearing: -40 }), layers: { pillars: 1, lines: 0.7, dim: 0.45 },
    labels: (t) => named(t, ['burjuman', 'business-bay']),
    play: async (run, t) => { await run.wait(1.8); if (!run.alive) return; t.overlays.net = 2; if (run.calm) t.overlays.settle(); },
  },
  {
    say: 'gold.com.say', more: 'gold.com.more', status: 'illustrative', view: (t) => t.fit(goldPlaces(t).map((s) => s.at)), layers: { lines: 0.8, stations: 1, areas: 1, nodes: 1, 'nodes-on': 1 },
    chart: (t) => gains(t, 'gold', 2), play: (_, t) => t.overlays.highlight(t.city.new.gold.communities, GOLD), point: pointAt((t) => t.city.new.gold.communities, GOLD),
  },
  {
    figure: (t) => t.hud.t('km', { n: 162 }), say: 'net.say', more: 'net.more', status: 'official', view: everywhere, layers: { lines: 1, stations: 1 },
    chart: (t) => bars([[2026, 90, 55, 'now'], [2029, 120, 67, 'blue'], [2032, 162, 85, 'gold']].map(([y, km, n, tone]) => ({ name: t.hud.year(y as number), value: km as number, label: `${t.hud.t('km', { n: km as number })} · ${t.hud.t('stations', { n: n as number })}`, tone: tone as 'now' }))),
  },
];

/** The average trip to the four hubs from every community, at each stage. Worked out once. */
const times = new WeakMap<object, Map<number, [number, number, number]>>();
const toHubs = (t: Tour) => { let m = times.get(t.city); if (!m) { m = new Map(t.city.communities.map((c) => [c.id, t.reach.toHubs(c.at)])); times.set(t.city, m); } return m; };
/** Communities whose average trip gets shorter, the largest saving first. */
const quicker = (t: Tour) => t.city.communities.filter((c) => c.pop >= SMALL).map((c) => ({ c, minutes: Math.round(toHubs(t).get(c.id)![0] - toHubs(t).get(c.id)![2]) })).filter((x) => x.minutes >= 1).sort((a, b) => b.minutes - a.minutes);
const added = (t: Tour) => GROUPS.map((_, i) => t.city.reached[2][i]! - t.city.reached[0][i]!) as Counts;

/** What every project adds up to for the whole city. The story ends on these; the list of projects opens with them. */
const impact: Beat[] = [
  {
    year: 2026, beside: 2032, pin: 0, net: 2, figure: (t) => thousands(t, t.city.within[2] - t.city.within[0]), say: 'all.heat.say', more: 'all.heat.more', values: (t) => ({ a: pc(t, share(t, 0)), b: pc(t, share(t, 2)) }), status: 'calculated',
    view: everywhere, layers: { heat: 1, lines: 0.8, stations: 0.7, dim: 0.3 }, play: (_, t) => divide(t, 'all.heat.say', 2026, 2032),
  },
  {
    year: 2032, figure: (t) => thousands(t, sum(quicker(t).filter((x) => x.minutes >= 5).map((x) => x.c.pop))), say: 'all.time.say', more: 'all.time.more', status: 'illustrative', view: everywhere,
    layers: { gain: 1, nodes: 0.7, 'nodes-on': 1, lines: 0.8, stations: 0.6 },
    chart: (t) => bars(quicker(t).slice(0, 5).map(({ c, minutes }) => ({ id: String(c.id), name: t.name(c), value: minutes, label: t.hud.t('min', { n: minutes }), tone: 'you' as const }))),
    point: pointAt(() => [], YOU),
  },
  {
    year: 2032, figure: (t) => t.hud.n(sum(added(t))), say: 'all.places.say', more: 'all.places.more', status: 'calculated', view: (t) => tilted(everywhere(t), 36, -14), layers: { catch: 1, lines: 0.9, stations: 0.8 },
    chart: (t) => places(t, added(t)),
  },
  {
    year: 2032, say: 'all.ease.say', more: 'all.ease.more', status: 'projection', view: (t) => ({ ...core(t), zoom: core(t).zoom - 0.7 }), layers: { pillars: 1, ways: 1, lines: 0.5, lanes: 1, dim: 0.45 },
    chart: (t) => facts([
      [t.hud.t('change', { a: 13, b: () => t.hud.t('min', { n: 6 }) }), t.hud.t('ease.street')], [pc(t, 0.59), t.hud.t('ease.bus')],
      [pc(t, 0.2), t.hud.t('ease.blue')], [pc(t, 0.23), t.hud.t('ease.gold')],
    ]),
  },
];

/** The list of projects, and the words that open that way of reading. */
const hub: Beat[] = [
  {
    year: 2026, say: 'hub.say', more: 'hub.more', next: 'hub.start', net: 2, view: everywhere, seconds: 0.01, layers: { lines: 1, stations: 0.9, lanes: 1 }, labels: projectLabels,
    actions: (t) => [{ label: t.hud.t('hub.skip'), quiet: true, run: () => t.open('hub', t.chapter.beats.length - 1) }],
    play: (_, t) => { t.overlays.year = 2027; },
  },
  ...impact,
  {
    year: 2032, say: 'hub.pick.say', more: 'hub.pick.more', view: everywhere, layers: { lines: 1, stations: 0.8, lanes: 1 }, labels: projectLabels,
    list: (t) => [
      ...t.chapters.filter((c) => c.project).map((c) => ({ id: c.id, lead: t.hud.year(c.year!), title: t.hud.t(c.stop), note: `${c.project!.figure(t)} ${t.hud.t(c.project!.line)}`, run: () => t.open(c.id) })),
      { id: 'you', lead: '', title: t.hud.t('stop.you'), note: t.hud.t('hub.you'), run: () => t.open('you') },
    ],
    point: (id, t) => { const c = t.chapters.find((x) => x.id === id); t.overlays.ring(c?.project ? c.project.at(t) : null); },
  },
];

/** What the chosen community gets: nearest station, trips to four places, time back and what is within a walk. */
function result(t: Tour) {
  const c = community(t, t.home!), nets: Net[] = [0, 1, 2], years = [2026, 2029, 2032];
  const near = nets.map((n) => t.reach.nearest(c.at, n)), closer = nets.find((n) => near[n]!.station !== near[0]!.station);
  const trips = HUBS.map(([key, id]) => ({ key, minutes: nets.map((n) => t.reach.between(c.at, station(t, id).at, n)) }));
  const best = trips.map((x) => ({ key: x.key, saved: x.minutes[0]! - x.minutes[2]! })).sort((a, b) => b.saved - a.saved)[0]!;
  return { c, near, closer, year: closer ? years[closer]! : 0, trips, best, hours: Math.round((best.saved * TRIPS) / 60), reach: t.reach.within(c.at, 2, 30) };
}
const you: Beat[] = [
  {
    year: 2032, say: 'you.ask', more: 'you.private', view: everywhere, layers: { lines: 0.8, stations: 0.6, nodes: 1, 'nodes-on': 1 }, chart: () => '',
    play: (_, t) => t.hud.picker(t.city.communities.map((c) => ({ id: String(c.id), name: t.name(c), also: `${c.en} ${c.ar} ${c.aka ?? ''}`, note: t.hud.t('residents', { n: thousands(t, c.pop) }) })), (id) => t.choose(Number(id))),
    point: (id, t) => { t.overlays.highlight(id ? [Number(id)] : [], YOU); },
  },
  {
    year: 2032, say: 'you.say', status: 'illustrative', layers: { lines: 1, stations: 0.8, reach: 1, arcs: 1, nodes: 0.5, 'nodes-on': 1, dim: 0.4 },
    values: (t) => { const r = result(t); return { name: t.name(r.c), a: t.name(r.near[0]!.station), akm: km(r.near[0]!.metres), b: t.name(r.near[r.closer ?? 0]!.station), bkm: km(r.near[r.closer ?? 0]!.metres), year: t.hud.year(r.year || 2026) }; },
    more: (t) => (result(t).closer ? 'you.near.new' : 'you.near.same'),
    view: (t) => { const r = result(t); return t.fit([r.c.at, r.near[0]!.station.at, ...r.reach.stations.map((i) => t.city.stations[i]!.at), ...HUBS.map(([, id]) => station(t, id).at)], 13.5); },
    chart: (t) => {
      const r = result(t), back = r.best.saved >= 2 ? t.hud.t('you.back', { h: r.hours, hub: t.hud.t(r.best.key) }) : t.hud.t('you.same');
      const rows = r.trips.map((x) => { const [a, , b] = x.minutes as [number, number, number]; return { name: t.hud.t(x.key), values: x.minutes, label: a === b ? t.hud.t('min', { n: a }) : t.hud.t('change', { a, b: () => t.hud.t('min', { n: b }) }) }; });
      return `<h3>${t.hud.t('you.trips')}</h3>${ranges(rows, [2026, 2029, 2032].map((y) => t.hud.year(y)))}<p class="back">${back}</p><h3>${t.hud.t('you.walk')}</h3><ul class="facts">${GROUPS.map((g, i) => `<li><b>${t.hud.n(r.c.walk[i]!)}</b> ${t.hud.t(`group.${g}`)}</li>`).join('')}</ul>`;
    },
    labels: (t) => [{ id: 'c-home', at: community(t, t.home!).at, html: (x) => `<b>${x.name(community(x, x.home!))}</b>` }, ...hubNames(t)],
    actions: (t) => [{ label: t.hud.t('you.again'), run: () => t.go(t.at[0], 0) }, { label: t.hud.t('explore'), quiet: true, run: () => t.explore() }],
    play: (_, t) => {
      const r = result(t);
      t.overlays.highlight([r.c.id], YOU);
      trips(t, r.c.at, 'you');
      t.overlays.reach(r.reach.stations.map((i) => ({ at: t.city.stations[i]!.at, a: 0.2 + 0.4 * (1 - r.reach.minutes[i]! / 30) })), YOU);
    },
  },
];

/**
 * Every chapter. A project is one entry here with its own steps: it then appears in the story, in its place by year, and in
 * the list of projects. To add a project, write its steps and add its line.
 */
export const CHAPTERS: Chapter[] = [
  { id: 'today', year: 2026, stop: 'stop.2026', name: 'stop.2026', beats: today, only: 'story' },
  { id: 'hub', year: null, stop: 'projects.all', name: 'projects.all', beats: hub, only: 'projects' },
  { id: 'mustaqbal', year: 2027, stop: 'stop.2027', name: 'stop.2027', beats: mustaqbal, project: { figure: (t) => t.hud.t('change', { a: 13, b: () => t.hud.t('min', { n: 6 }) }), line: 'card.street', at: () => STREET } },
  { id: 'bus', year: 2027, stop: 'stop.bus', name: 'stop.bus', beats: bus, project: { figure: (t) => t.hud.t('km', { n: 20.6 }), line: 'card.bus', at: () => NAIF } },
  { id: 'blue', year: 2029, stop: 'stop.2029', name: 'stop.2029', beats: blue, project: { figure: (t) => thousands(t, t.city.new.blue.residents), line: 'card.blue', at: (t) => station(t, 'al-warqaa').at } },
  { id: 'gold', year: 2032, stop: 'stop.2032', name: 'stop.2032', beats: gold, project: { figure: (t) => pc(t, 0.23), line: 'card.gold', at: (t) => station(t, 'gold-mbr-gardens').at } },
  { id: 'everyone', year: null, stop: 'stop.all', name: 'stop.all', beats: impact, only: 'story' },
  { id: 'you', year: null, stop: 'stop.you', name: 'stop.you', beats: you },
];
