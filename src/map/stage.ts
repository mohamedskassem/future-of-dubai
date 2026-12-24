import type { LngLat } from './geo';
import type { BasemapYear } from './styles';

export interface Padding { top: number; bottom: number; left: number; right: number }
export interface Pose { center: LngLat; zoom: number; pitch: number; bearing: number }

/** The parts of a map the experience uses. Mapbox GL JS provides them; so does the development rig. */
export interface OneMap {
  jumpTo(o: Pose & { padding?: Padding }): unknown;
  project(p: LngLat): { x: number; y: number };
  unproject(p: [number, number]): { lng: number; lat: number };
  getZoom(): number;
  getPitch(): number;
  getBearing(): number;
  getCenter(): { lng: number; lat: number };
  triggerRepaint(): void;
  remove(): void;
  once(event: 'idle', done: () => void): unknown;
  on(event: 'move' | 'movestart', fn: (e: { originalEvent?: unknown }) => void): unknown;
  /** Place names on the map itself, where the map has them. */
  setLanguage?(lang: string): unknown;
}

/** Makes a map for a year inside an element. `ready` settles once it is worth looking at, and rejects if it never will be. */
export type MakeMap = (box: HTMLElement, year: BasemapYear, pose: Pose) => { map: OneMap; ready: Promise<void> };

interface Sheet { year: BasemapYear; box: HTMLElement; map: OneMap; ready: Promise<void> }

/** The city on stage. One basemap, or two: while one year gives way to the next, or side by side for a before and after. */
export class Stage {
  private front!: Sheet;
  private back: Sheet | null = null;
  private pose!: Pose & { padding?: Padding };
  /** Called when the visitor moves the map themselves. */
  onTouch: () => void = () => {};
  /** Called as each year's map arrives and leaves, so layers can be put on it. */
  onSheet: (map: OneMap, on: boolean) => void = () => {};
  private free = false;
  private side: { year: BasemapYear; at: number } | null = null;
  private bar = Object.assign(document.createElement('button'), { className: 'divide off' });
  private change: { year: BasemapYear; done: Promise<boolean> } | null = null;
  private fade: Animation | null = null;
  private frames = 0;

  constructor(readonly host: HTMLElement, private make: MakeMap) {}

  get year() { return this.front.year; }
  get map() { return this.front.map; }

  private sheet(year: BasemapYear): Sheet {
    const box = document.createElement('div');
    box.className = 'sheet';
    this.host.prepend(box);
    const { map, ready } = this.make(box, year, this.pose);
    ready.then(() => this.onSheet(map, true), () => {}).catch((e) => console.error(e));
    map.on('movestart', (e) => { if (e.originalEvent) this.onTouch(); });
    // Side by side, the year underneath follows every move of the one on top.
    map.on('move', () => { if (this.side && this.front?.map === map && this.back) this.back.map.jumpTo(this.seen()); });
    return { year, box, map, ready };
  }
  async open(year: BasemapYear, pose: Pose) {
    this.pose = pose;
    this.front = this.sheet(year);
    this.host.append(this.bar);
    this.bar.innerHTML = '<i></i>';
    const drag = (e: PointerEvent) => { if (this.side && e.buttons) { const r = this.host.getBoundingClientRect(); this.split = (e.clientX - r.left) / r.width; } };
    this.bar.onpointerdown = (e) => { this.bar.setPointerCapture(e.pointerId); this.onDivide(); };
    this.bar.onpointermove = drag;
    this.bar.onkeydown = (e) => { const d = e.key === 'ArrowLeft' ? -0.04 : e.key === 'ArrowRight' ? 0.04 : 0; if (d && this.side) { e.stopPropagation(); this.onDivide(); this.split = this.side.at + d; } };
    await this.front.ready;
  }

  /** Start loading a year before it is needed. It waits underneath, unseen. */
  prepare(year: BasemapYear) {
    if (this.back?.year === year || (this.front.year === year && !this.back)) return;
    this.drop();
    if (this.front.year === year) return;
    this.back = this.sheet(year);
  }
  private drop() {
    this.fade?.cancel();
    this.fade = null;
    this.change = null;
    this.front.box.style.pointerEvents = '';
    this.front.box.style.clipPath = '';
    this.side = null;
    this.bar.classList.add('off');
    if (this.back) this.onSheet(this.back.map, false);
    this.back?.map.remove();
    this.back?.box.remove();
    this.back = null;
  }

  /** Let the next year show through. Resolves false if that basemap could not load, leaving the present one up. */
  show(year: BasemapYear, seconds: number): Promise<boolean> {
    if (this.side) this.together(year === this.back?.year);
    this.prepare(year);
    if (this.change?.year === year) return this.change.done;
    const change = { year, done: this.reveal(year, seconds) };
    this.change = change;
    void change.done.finally(() => { if (this.change === change) this.change = null; });
    return change.done;
  }
  private async reveal(year: BasemapYear, seconds: number) {
    const next = this.back;
    if (!next) return this.front.year === year;
    try { await next.ready; } catch (e) {
      console.error(e);
      if (this.back === next) this.drop();
      return false;
    }
    if (this.back !== next) return false; // another year was asked for meanwhile
    // Bring it to where the camera is now, and give it a moment to fill in.
    next.map.jumpTo(this.pose);
    await new Promise<void>((done) => { next.map.once('idle', done); next.map.triggerRepaint(); setTimeout(done, 5000); });
    if (this.back !== next) return false;
    const old = this.front;
    old.box.style.pointerEvents = 'none';
    this.fade = old.box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: seconds * 1000, easing: 'ease-in-out', fill: 'forwards' });
    await this.fade.finished.catch(() => {});
    if (this.back !== next) return false;
    this.front = next;
    this.back = null;
    this.fade = null;
    this.onSheet(old.map, false);
    old.map.remove();
    old.box.remove();
    return true;
  }

  jumpTo(o: Pose & { padding?: Padding }) {
    this.pose = o;
    this.front.map.jumpTo(o);
  }
  /** Draws a frame. A year still waiting underneath only looks up now and then, so it can load without costing much. */
  repaint() {
    if (this.free) this.pose = { ...this.seen(), padding: this.pose.padding };
    this.front.map.triggerRepaint();
    if (this.back && (this.side || this.fade || ++this.frames % 45 === 0)) { this.back.map.jumpTo(this.pose); this.back.map.triggerRepaint(); }
  }
  seen(): Pose {
    const { map } = this.front, c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  }
  /** While the visitor has the camera, the stage follows the map instead of leading it. */
  follow(on: boolean) { this.free = on; }

  /** The line between two years. */
  get divider(): HTMLElement { return this.bar; }
  /** Called when the visitor moves the divider. */
  onDivide: () => void = () => {};
  /** Puts a later year beside the present one, divided by a line the visitor can drag. Resolves false if it could not load. */
  async beside(year: BasemapYear): Promise<boolean> {
    if (this.side?.year === year) return true;
    if (this.front.year === year) return false;
    this.prepare(year);
    const next = this.back!;
    try { await next.ready; } catch (e) { console.error(e); if (this.back === next) this.drop(); return false; }
    if (this.back !== next) return false;
    next.map.jumpTo(this.pose);
    this.side = { year, at: 1 };
    this.bar.classList.remove('off');
    this.split = 1;
    return true;
  }
  /** The two years on either side of the divider, earlier first, while a before and after is up. */
  get sides(): [BasemapYear, BasemapYear] | null { return this.side && this.back ? [this.front.year, this.back.year] : null; }
  /** Where the divider stands, from 0 to 1 across the stage in reading order: the earlier year fills the part before it. */
  get split() { return this.side?.at ?? 1; }
  set split(u: number) {
    if (!this.side) return;
    const at = Math.max(0, Math.min(1, u)), rtl = getComputedStyle(this.host).direction === 'rtl';
    this.side.at = at;
    const pc = `${((1 - at) * 100).toFixed(2)}%`, x = `${(at * 100).toFixed(2)}%`;
    this.front.box.style.clipPath = rtl ? `inset(0 0 0 ${x})` : `inset(0 ${pc} 0 0)`;
    this.bar.style.left = rtl ? `${((1 - at) * 100).toFixed(2)}%` : x;
    this.bar.setAttribute('aria-valuenow', String(Math.round((rtl ? 1 - at : at) * 100)));
  }
  /** Ends the before and after, keeping the later year if asked. */
  private together(later: boolean) {
    const next = this.back;
    if (!this.side || !next) return;
    this.side = null;
    this.bar.classList.add('off');
    this.front.box.style.clipPath = '';
    if (!later) { this.drop(); return; }
    const old = this.front;
    this.front = next;
    this.back = null;
    this.onSheet(old.map, false);
    old.map.remove();
    old.box.remove();
  }
  /** Leaves the before and after on the earlier year. */
  apart() { this.together(false); }
  speak(lang: string) { this.front.map.setLanguage?.(lang); this.back?.map.setLanguage?.(lang); }
  project(p: LngLat) { return this.front.map.project(p); }
  /** Where a point on screen is on the ground. */
  ground(p: [number, number]): LngLat { const g = this.front.map.unproject(p); return [g.lng, g.lat]; }
  size(): [number, number] { return [this.host.clientWidth, this.host.clientHeight]; }
}
