import type { City, Net } from './city/data';
import { netOf } from './city/data';
import { Reach } from './city/reach';
import type { Key, Lang, Values } from './i18n';
import type { Director } from './map/camera';
import { frameOf } from './map/camera';
import type { LngLat } from './map/geo';
import type { Overlays } from './map/overlays';
import type { Pose, Stage } from './map/stage';
import type { BasemapYear } from './map/styles';
import type { Action, Card, Hud, Row, Status } from './ui/hud';

/** Animation that ends the moment the visitor moves on. */
export class Run {
  alive = true;
  private ticks = new Set<(dt: number) => void>();
  private ends: (() => void)[] = [];
  constructor(readonly calm: boolean) {}
  stop() { this.alive = false; this.ticks.clear(); this.ends.forEach((f) => f()); }
  frame(dt: number) { for (const t of [...this.ticks]) t(dt); }
  /** Something to undo when this step is left. */
  after(f: () => void) { this.ends.push(f); }
  /** Calls `fn` with 0 to 1 over some seconds. With reduced motion it goes straight to the end. */
  tween(seconds: number, fn: (u: number) => void) {
    return new Promise<void>((done) => {
      if (!this.alive) return;
      if (this.calm) { fn(1); done(); return; }
      let t = 0;
      const tick = (dt: number) => { t = Math.min(1, t + dt / seconds); fn(t); if (t >= 1) { this.ticks.delete(tick); done(); } };
      fn(0);
      this.ticks.add(tick);
    });
  }
  wait(seconds: number) { return this.tween(this.calm ? 0 : seconds, () => {}); }
}

export interface Label { id: string; at: LngLat; html: (t: Tour) => string; cls?: string }
export interface Beat {
  say: Key;
  values?: (t: Tour) => Values;
  figure?: (t: Tour) => string;
  more?: Key | ((t: Tour) => Key);
  status?: Status;
  /** A year other than the chapter's own. */
  year?: BasemapYear;
  /** A later year to put beside this one, with a divider to drag. */
  beside?: BasemapYear;
  net?: Net;
  /** With `beside`: the stage of the network the earlier side is held at, so each side shows its own. */
  pin?: Net;
  view: (t: Tour) => Pose;
  /** A camera that keeps moving, very slowly, given the seconds since the step began. Still with reduced motion. */
  drift?: (t: Tour, seconds: number) => Pose;
  seconds?: number;
  layers: Record<string, number>;
  chart?: (t: Tour) => string;
  labels?: (t: Tour) => Label[];
  actions?: (t: Tour) => Action[];
  /** Choices that change what the step is about, shown above its words. */
  tabs?: (t: Tour) => Action[];
  /** Rows to choose from, each opening something. */
  list?: (t: Tour) => Row[];
  next?: Key;
  play?: (run: Run, t: Tour) => void | Promise<void>;
  /** Called when the pointer rests on a chart row, with the row's id. */
  point?: (id: string | null, t: Tour) => void;
}
/** Two ways to read the same chapters: one story from start to end, or a list of projects to open one at a time. */
export type Mode = 'story' | 'projects';
export interface Chapter {
  id: string; year: BasemapYear | null; stop: Key; name: Key; beats: Beat[];
  /** Shown in one way of reading only. A chapter without this is in both. */
  only?: Mode;
  /** A project a visitor can open on its own: its headline figure, the line under it, and where it is. */
  project?: { figure: (t: Tour) => string; line: Key; at: (t: Tour) => LngLat };
}
/** The years a visitor can switch between while looking around. */
const YEARS: BasemapYear[] = [2026, 2027, 2029, 2032];

const TOGGLES: [string, Key][] = [['stations', 'layer.stations'], ['heat', 'layer.heat'], ['nodes', 'layer.nodes'], ['lanes', 'layer.lanes'], ['pillars', 'layer.pillars']];

/** The guided tour, and the free look around that any step can turn into. */
export class Tour {
  readonly reach: Reach;
  at: [number, number] = [0, 0];
  /** The community the visitor chose, if any. It stays in this page. */
  home: number | null = null;
  /** True while the visitor is looking around on their own. */
  exploring = false;
  private run: Run;
  private year: BasemapYear = 2026;
  private picked: { kind: 'station' | 'community'; id: string } | null = null;
  private layers: Record<string, number> = {};
  private clock = 0;
  mode: Mode = 'story';
  private marked = '';

  constructor(readonly city: City, readonly stage: Stage, readonly overlays: Overlays, readonly director: Director, readonly hud: Hud, readonly calm: boolean, readonly chapters: Chapter[]) {
    this.reach = new Reach(city);
    this.run = new Run(calm);
    stage.onTouch = () => this.explore();
    stage.onDivide = () => { this.dividing = true; };
    overlays.onPick = (kind, id) => this.pick(kind, id);
    hud.onStop = (i) => this.stop(i);
    hud.onHome = () => this.go(this.mode === 'story' ? this.story[0]! : this.hub[0], 0);
    hud.onMode = (mode) => this.setMode(mode);
    hud.onPoint = (id) => { if (!this.exploring) this.beat.point?.(id, this); };
    addEventListener('keydown', (e) => {
      if ((e.target as Element).closest?.('input, dialog')) return;
      const forward = this.hud.lang === 'ar' ? 'ArrowLeft' : 'ArrowRight', back = this.hud.lang === 'ar' ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === forward || e.key === 'PageDown') this.next();
      else if (e.key === back || e.key === 'PageUp') this.back();
    });
    addEventListener('resize', () => { if (!this.exploring) this.aim(0.01); });
  }

  get lang(): Lang { return this.hud.lang; }
  get chapter() { return this.chapters[this.at[0]]!; }
  get beat() { return this.chapter.beats[this.at[1]]!; }
  /** True once the visitor has moved the divider themselves. */
  dividing = false;
  /** A view that holds some places clear of the words. */
  fit(points: LngLat[], tightest?: number): Pose { return frameOf(points, this.stage.size(), this.hud.padding(), tightest); }
  /** A name in the visitor's language, without a former name in brackets. */
  name(x: { en: string; ar: string }) { return (this.lang === 'ar' ? x.ar : x.en).replace(/\s*\([^)]*\)/g, ''); }

  /** Chapters in the order the story tells them. */
  private get story() { return this.chapters.flatMap((c, i) => (c.only === 'projects' ? [] : [i])); }
  /** The list of projects: the last step of the chapter that opens that way of reading. */
  private get hub(): [number, number] { const i = this.chapters.findIndex((c) => c.only === 'projects'); return [i, this.chapters[i]!.beats.length - 1]; }
  private stops() {
    if (this.exploring) return YEARS.map((y) => ({ year: this.hud.year(y), name: '' }));
    const stop = (c: Chapter) => ({ year: c.year ? this.hud.year(c.year) : this.hud.t(c.stop), name: c.year ? this.hud.t(c.stop) : '' });
    if (this.mode === 'story') return this.story.map((i) => stop(this.chapters[i]!));
    return [{ year: this.hud.t('projects.all'), name: '' }, ...(this.chapter.only === 'projects' ? [] : [stop(this.chapter)])];
  }
  /** Draws the bar along the bottom: the story's stops, the way back to the list of projects, or years while looking around. */
  private mark() {
    const sides = this.stage.sides, stops = this.stops();
    const current = this.exploring ? YEARS.indexOf(this.year) : this.mode === 'story' ? this.story.indexOf(this.at[0]) : this.chapter.only === 'projects' ? 0 : 1;
    const both = this.exploring && sides ? [YEARS.indexOf(sides[0]), YEARS.indexOf(sides[1])] as [number, number] : null, key = JSON.stringify([stops, current, both]);
    if (key === this.marked) return;
    this.marked = key;
    this.hud.timeline(stops, current, both);
  }

  /** Whether this is the last step of its chapter. The visitor's own chapter stops at its question until a community is chosen. */
  private get ends() { return this.at[1] + 1 >= this.chapter.beats.length || (this.chapter.id === 'you' && this.home == null); }

  start(chapter = 0, beat = 0) { this.go(chapter, beat); }
  next() {
    const [c, b] = this.at;
    if (this.exploring) this.resume();
    else if (!this.ends) this.go(c, b + 1);
    else if (this.mode === 'projects') { if (this.chapter.only !== 'projects') this.go(...this.hub); }
    else { const n = this.story[this.story.indexOf(c) + 1]; if (n != null) this.go(n, 0); }
  }
  back() {
    const [c, b] = this.at;
    if (this.exploring) this.resume();
    else if (b > 0) this.go(c, b - 1);
    else if (this.mode === 'projects') { if (this.chapter.only !== 'projects') this.go(...this.hub); }
    else { const p = this.story[this.story.indexOf(c) - 1]; if (p != null) this.go(p, this.chapters[p]!.beats.length - 1); }
  }
  /** Opens a chapter by name: a project from the list, or the visitor's own community. */
  open(id: string, beat = 0) { this.go(this.chapters.findIndex((c) => c.id === id), beat); }
  /** Switches between the story and the list of projects. A project that is open stays open. */
  setMode(mode: Mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.hud.setMode(mode);
    if (this.chapter.only && this.chapter.only !== mode) this.go(mode === 'story' ? this.story[0]! : this.hub[0], 0);
    else this.refresh();
  }

  /** A stop on the bar along the bottom. */
  private stop(i: number) {
    if (this.exploring) { void this.setYear(YEARS[i]!, 1.2); this.card(); return; }
    if (this.mode === 'story') this.go(this.story[i]!, 0);
    else if (i === 0) this.go(...this.hub);
    else this.go(this.at[0], 0);
  }
  private async setYear(year: BasemapYear, seconds: number, net: Net = netOf(year)) {
    this.year = year;
    this.overlays.net = net;
    this.overlays.year = year;
    this.mark();
    if (this.stage.year === year && !this.stage.sides) return;
    const slow = setTimeout(() => this.hud.note(this.hud.t('loading.year', { year: this.hud.year(year) })), 900);
    const ok = await this.stage.show(year, this.calm ? 0.01 : seconds);
    clearTimeout(slow);
    if (this.year === year) this.hud.note(ok ? null : this.hud.t('failed.year', { year: this.hud.year(year) }));
    this.mark();
  }

  go(chapter: number, beat: number) {
    // The visitor's own result needs a community: without one, the step that asks for it comes first.
    if (this.chapters[chapter]!.id === 'you' && this.home == null) beat = 0;
    this.run.stop();
    this.run = new Run(this.calm);
    this.at = [chapter, beat];
    this.exploring = false;
    this.picked = null;
    this.dividing = false;
    this.overlays.unpin();
    this.director.take();
    const b = this.beat, year = b.year ?? this.chapter.year ?? this.year;
    this.layers = { ...b.layers };
    this.overlays.only(this.layers);
    this.overlays.highlight([]);
    this.overlays.places(null);
    this.overlays.ring(null);
    this.overlays.route(null);
    this.overlays.movers([]);
    this.overlays.reach([]);
    this.overlays.arcs([]);
    this.overlays.lane(null);
    this.overlays.served(false);
    this.clock = 0;
    for (const id of ['red', 'green', 'blue', 'gold'] as const) this.overlays.trim(id, 1);
    this.hud.untag();
    void this.setYear(year, 1.6, b.net).then(async () => {
      if (!b.beside || this.beat !== b || this.exploring) return;
      const run = this.run;
      if (!(await this.stage.beside(b.beside)) || !run.alive) { if (run.alive) this.hud.note(this.hud.t('failed.year', { year: this.hud.year(b.beside) })); return; }
      this.mark();
      if (b.pin != null) this.overlays.pin(this.stage.map as never, b.pin);
      // The divider comes to rest in the middle of the map that the words leave free.
      const pad = this.hud.padding(), w = this.stage.size()[0], start = this.lang === 'ar' ? pad.right : pad.left, rest = (start + (w - pad.left - pad.right) / 2) / w;
      void run.tween(1.4, (u) => { if (!this.dividing) this.stage.split = 1 - (1 - rest) * u * u * (3 - 2 * u); });
    });
    // Pillars and roads start at this step's stage. A step that wants them to move changes the stage as it plays.
    this.overlays.settle();
    this.card();
    this.labels();
    this.aim(b.seconds ?? 3);
    void b.play?.(this.run, this);
  }
  private aim(seconds: number) {
    this.director.padding = this.hud.padding();
    const b = this.beat;
    if (b.drift && !this.calm) this.director.track(() => b.drift!(this, this.clock), seconds);
    else this.director.to(b.view(this), seconds);
  }
  private labels() {
    this.hud.untag();
    for (const l of this.beat.labels?.(this) ?? []) this.hud.tag(l.id, l.at, () => l.html(this), l.cls ?? 'name');
  }

  /** Writes the words for wherever the visitor is. Called again when the language changes. */
  card() {
    const { hud } = this, [c, b] = this.at, beat = this.beat, ends = this.ends, listed = this.mode === 'projects';
    if (this.exploring) { hud.show(this.exploreCard()); return; }
    const more = typeof beat.more === 'function' ? beat.more(this) : beat.more;
    const kicker = this.chapter.year ? `${hud.year(this.chapter.year)} · ${hud.t(this.chapter.name)}` : hud.t(this.chapter.name);
    // In the list of projects a chapter ends back at the list. In the story it leads to the next chapter.
    const after = this.chapters[this.story[this.story.indexOf(c) + 1] ?? -1], home = this.chapter.only === 'projects';
    const next = !ends ? hud.t(beat.next ?? 'next') : listed ? (home ? '' : hud.t('projects.back')) : after ? hud.t(beat.next ?? 'next.chapter', { name: after.year ? `${hud.year(after.year)}: ${hud.t(after.stop)}` : hud.t(after.stop) }) : '';
    const first = b === 0 && (listed ? home : this.story.indexOf(c) === 0);
    const card: Card = {
      kicker, say: hud.t(beat.say, beat.values?.(this)), figure: beat.figure?.(this), more: more && hud.t(more, beat.values?.(this)), chart: beat.chart?.(this), status: beat.status,
      actions: beat.actions?.(this), tabs: beat.tabs?.(this), list: beat.list?.(this), step: [b, this.chapter.beats.length], back: first ? undefined : () => this.back(), next: next ? { label: next, run: () => this.next() } : undefined,
    };
    hud.show(card);
  }
  /** Redraws the words and names after something changed. */
  refresh() { this.marked = ''; this.mark(); this.card(); if (!this.exploring) this.labels(); else this.pin(); }

  /** The visitor takes the map. */
  explore() {
    if (this.exploring) return;
    this.run.stop();
    this.exploring = true;
    this.overlays.unpin();
    this.director.release();
    // With a divider up, the year in front is the one that stays.
    if (this.stage.sides) this.year = this.stage.year;
    this.overlays.year = this.year;
    // The lines and stations stay, with whichever of the switchable layers the step had on.
    const had = this.layers;
    this.layers = { lines: 1, stations: 1 };
    for (const [id] of TOGGLES) this.layers[id] ??= had[id] ? 1 : 0;
    this.overlays.only(this.layers);
    this.overlays.highlight([]);
    this.overlays.lane(null);
    this.overlays.arcs([]);
    this.hud.untag();
    this.mark();
    this.card();
  }
  resume() { this.go(...this.at); }

  private pick(kind: 'station' | 'community', id: string) {
    if (!this.exploring && kind === 'community' && this.beat.say === 'you.ask') { this.choose(Number(id)); return; }
    if (!this.overlays.visible(kind === 'station' ? 'stations' : 'nodes')) return;
    this.explore();
    this.picked = { kind, id };
    this.card();
    this.pin();
  }
  private pin() {
    this.hud.untag();
    this.overlays.ring(null);
    const p = this.picked;
    if (!p) return;
    const x = p.kind === 'station' ? this.city.stations.find((s) => s.id === p.id)! : this.city.communities.find((c) => String(c.id) === p.id)!;
    this.hud.tag('picked', x.at, () => `<b>${this.name(x)}</b>`, 'name');
    if (p.kind === 'station') this.overlays.ring(x.at);
  }

  /** Remembers the visitor's community for this visit and moves to its results. */
  choose(id: number) {
    this.home = id;
    this.open('you', 1);
  }

  private exploreCard(): Card {
    const { hud, city } = this, p = this.picked, year = hud.year(this.year);
    const actions: Action[] = TOGGLES.map(([id, key]) => ({ label: hud.t(key), on: !!this.layers[id], run: () => { this.layers[id] = this.layers[id] ? 0 : 1; this.overlays.show(id, this.layers[id]); this.card(); } }));
    const next = { label: hud.t('resume'), run: () => this.resume() };
    if (!p) return { kicker: hud.t('explore.kicker', { year }), say: hud.t('explore.say'), more: hud.t('explore.more'), actions, next };
    const groups = (['parks', 'schools', 'health', 'leisure', 'work'] as const).map((g) => hud.t(`group.${g}`));
    const list = (counts: number[]) => `<ul class="facts">${counts.map((n, i) => `<li><b>${hud.n(n)}</b> ${groups[i]}</li>`).join('')}</ul>`;
    if (p.kind === 'station') {
      const s = city.stations.find((x) => x.id === p.id)!, opens = s.stage === 2 ? 2032 : s.stage === 1 ? 2029 : 0;
      return {
        kicker: [...s.lines.map((l) => hud.t(`line.${l}`)), opens ? hud.t('opens', { year: hud.year(opens) }) : hud.t('open.now')].join(' · '),
        figure: hud.n(Math.round(s.pop / 100) * 100), say: hud.t('station.say', { name: this.name(s) }), more: hud.t(s.approx ? 'station.approx' : 'station.places'),
        chart: s.approx ? undefined : list(s.places), status: s.approx ? 'illustrative' : 'calculated', actions, next,
      };
    }
    const c = city.communities.find((x) => String(x.id) === p.id)!, net = netOf(this.year), near = this.reach.nearest(c.at, net);
    return {
      kicker: hud.t('community.kicker'), figure: hud.n(Math.round(c.pop / 100) * 100), say: hud.t('community.say', { name: this.name(c) }),
      more: hud.t('community.more', { year, station: this.name(near.station), km: Math.round(near.metres / 100) / 10 }),
      chart: list(c.walk), status: 'calculated', actions: [{ label: hud.t('community.mine'), run: () => this.choose(c.id) }, ...actions], next,
    };
  }

  frame(dt: number) { this.clock += dt; this.run.frame(dt); }
}
