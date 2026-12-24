import { digits, text, type Key, type Lang, type Values } from '../i18n';
import { metresPerPixel, type LngLat } from '../map/geo';
import type { Padding, Stage } from '../map/stage';

/** How sure a figure is. Always written in words, with a line drawn to match. */
export type Status = 'official' | 'calculated' | 'projection' | 'illustrative';
export interface Action { label: string; run: () => void; on?: boolean; quiet?: boolean }
/** One row of a list to choose from: something short in front, a title, and a line under it. */
export interface Row { id: string; lead: string; title: string; note: string; run: () => void }
/** What the words beside the map say at one step of the tour. */
export interface Card {
  kicker: string;
  figure?: string;
  say: string;
  more?: string;
  /** A small chart or list, as markup from our own code. */
  chart?: string;
  status?: Status;
  actions?: Action[];
  /** Choices that change what the whole card is about, shown above its words. */
  tabs?: Action[];
  list?: Row[];
  /** Step within the chapter, and how many there are. */
  step?: [number, number];
  back?: () => void;
  next?: { label: string; run: () => void };
}
export interface Stop { year: string; name: string }
export interface Choice { id: string; name: string; also: string; note: string }
type Place = LngLat | (() => LngLat);
interface Tag { el: HTMLElement; at: Place; write: () => string }

const el = <K extends keyof HTMLElementTagNameMap>(name: K, cls: string, text = '') => Object.assign(document.createElement(name), { className: cls, textContent: text });
const button = (cls: string, label: string, run: () => void) => Object.assign(el('button', cls, label), { onclick: run });

/** Everything drawn in HTML over the map: the words, the timeline, the scale and place names. */
export class Hud {
  readonly root = el('div', 'hud');
  private top = el('header', 'top');
  private panel = el('section', 'panel');
  private line = el('nav', 'timeline');
  private notice = el('p', 'notice');
  private scale = el('div', 'scale');
  private tagBox = el('div', 'tags');
  private sheet = el('dialog', '');
  private tags = new Map<string, Tag>();
  private steps = '';
  private stops: Stop[] = [];
  private current = 0;
  private sides: [number, number] | null = null;

  onLanguage: (lang: Lang) => void = () => {};
  onHome: () => void = () => {};
  onStop: (index: number) => void = () => {};
  onMode: (mode: 'story' | 'projects') => void = () => {};
  /** Which way of reading is on, for the switch at the top. */
  mode: 'story' | 'projects' = 'story';
  /** A logo to show beside the title, as an address or a data URL. */
  brand = '';
  /** Called when the pointer rests on a row of a chart that names something on the map, and when it leaves. */
  onPoint: (id: string | null) => void = () => {};

  constructor(parent: HTMLElement, public lang: Lang) {
    this.root.append(this.tagBox, this.top, this.panel, this.line, this.scale, this.notice, this.sheet);
    this.notice.setAttribute('role', 'status');
    this.panel.setAttribute('aria-live', 'polite');
    this.scale.setAttribute('aria-hidden', 'true');
    this.sheet.onclick = (e) => { if (e.target === this.sheet) this.sheet.close(); };
    const row = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id ?? null;
    this.panel.addEventListener('pointerover', (e) => this.onPoint(row(e)));
    this.panel.addEventListener('pointerleave', () => this.onPoint(null));
    this.panel.addEventListener('focusin', (e) => this.onPoint(row(e)));
    parent.append(this.root);
    this.chrome();
  }

  t(key: Key, values?: Values) { return text(this.lang, key, values); }
  n(value: number) { return digits(value, this.lang); }
  /** A year, without the thousands separator a number would get. */
  year(y: number) { return digits(y, this.lang).replace(/[,٬]/g, ''); }

  setLanguage(lang: Lang) { this.lang = lang; this.steps = ''; this.chrome(); }
  setMode(mode: 'story' | 'projects') { this.mode = mode; this.chrome(); }

  /** The fixed parts: title, method and language. */
  private chrome() {
    document.documentElement.lang = this.lang;
    document.documentElement.dir = this.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = this.t('title');
    const other = this.lang === 'ar' ? 'en' : 'ar', nav = el('nav', '');
    const lang = button('', this.t('language'), () => this.onLanguage(other));
    lang.lang = other;
    nav.append(button('', this.t('method'), () => this.sheet.showModal()), lang);
    const lead = el('div', 'lead'), modes = el('div', 'modes');
    lead.append(button('home', this.t('title'), () => this.onHome()));
    if (this.brand) lead.append(Object.assign(el('img', 'brand'), { src: this.brand, alt: this.t('brand') }));
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', this.t('mode'));
    for (const m of ['story', 'projects'] as const) { const b = button('', this.t(`mode.${m}`), () => this.onMode(m)); b.setAttribute('aria-pressed', String(m === this.mode)); modes.append(b); }
    this.top.replaceChildren(lead, modes, nav);
    this.sheet.replaceChildren(el('h2', '', this.t('method')), ...(['method.labels', 'method.reach', 'method.areas', 'method.load', 'method.trips', 'method.gold', 'method.bus', 'method.private', 'method.sources'] as Key[]).map((k) => Object.assign(el('p', ''), { innerHTML: this.t(k) })), Object.assign(button('', this.t('close'), () => this.sheet.close()), { autofocus: true }));
    this.line.setAttribute('aria-label', this.t('timeline'));
    this.tags.forEach((tag) => { tag.el.innerHTML = tag.write(); });
  }

  /** The words beside the map. Text comes from our own files and data, so markup in it is safe. */
  show(card: Card) {
    const p = this.panel, parts: HTMLElement[] = [el('p', 'kicker', card.kicker)];
    if (card.tabs?.length) {
      const tabs = el('div', 'actions tabs');
      tabs.append(...card.tabs.map((a) => { const b = button('', a.label, a.run); if (a.on != null) b.setAttribute('aria-pressed', String(a.on)); return b; }));
      parts.push(tabs);
    }
    if (card.figure) parts.push(Object.assign(el('p', 'figure'), { innerHTML: card.figure }));
    parts.push(Object.assign(el('h2', 'say'), { innerHTML: card.say }));
    if (card.more) parts.push(Object.assign(el('p', 'more'), { innerHTML: card.more }));
    if (card.chart != null) parts.push(Object.assign(el('div', 'chart'), { innerHTML: card.chart }));
    if (card.status) parts.push(Object.assign(el('p', `status ${card.status}`), { innerHTML: `<i></i>${this.t(`status.${card.status}`)}` }));
    if (card.actions?.length) {
      const box = el('div', 'actions');
      box.append(...card.actions.map((a) => { const b = button(a.quiet ? 'quiet' : '', a.label, a.run); if (a.on != null) b.setAttribute('aria-pressed', String(a.on)); return b; }));
      parts.push(box);
    }
    if (card.list?.length) {
      const list = el('ul', 'rows');
      list.append(...card.list.map((r) => { const li = el('li', ''), b = button('', '', r.run); b.dataset.id = r.id; b.append(el('b', '', r.lead), el('span', 'title', r.title), el('span', 'note', r.note)); li.append(b); return li; }));
      parts.push(list);
    }
    if (card.next || card.back) {
      const nav = el('div', 'nav');
      if (card.back) nav.append(button('quiet', this.t('back'), card.back));
      if (card.next) nav.append(button('next', card.next.label, card.next.run));
      if (card.step) nav.append(Object.assign(el('span', 'steps'), { innerHTML: Array.from({ length: card.step[1] }, (_, i) => `<i${i === card.step![0] ? ' class="on"' : ''}></i>`).join(''), ariaLabel: this.t('step', { n: card.step[0] + 1, of: card.step[1] }) }));
      parts.push(nav);
    }
    p.replaceChildren(...parts);
    p.classList.remove('in');
    void p.offsetWidth;
    p.classList.add('in');
  }
  /** The element a chapter can fill itself, for the one screen that takes typing. */
  get chart() { return this.panel.querySelector<HTMLElement>('.chart'); }

  /** A list to choose a community from, with a box to type its name. Nothing typed or chosen leaves the page. */
  picker(list: Choice[], done: (id: string) => void) {
    const box = this.chart!, input = Object.assign(el('input', ''), { type: 'search', placeholder: this.t('you.search'), autocomplete: 'off', spellcheck: false });
    input.setAttribute('aria-label', this.t('you.search'));
    const out = el('ul', 'choices');
    const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u064B-\u0652\u0300-\u036f'’]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/(^|\s)(ال|لل)/g, '$1');
    const draw = () => {
      const q = fold(input.value.trim()), hits = (q ? list.filter((c) => fold(`${c.name} ${c.also}`).includes(q)) : list).slice(0, 7);
      out.replaceChildren(...hits.map((c) => { const li = el('li', ''), b = button('', '', () => done(c.id)); b.dataset.id = c.id; b.append(el('b', '', c.name), el('span', '', c.note)); li.append(b); return li; }));
      if (!hits.length) out.append(el('li', 'none', this.t('you.none')));
    };
    input.oninput = draw;
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') out.querySelector('button')?.click(); };
    box.replaceChildren(input, out);
    draw();
  }

  /** The years along the bottom. `sides` marks two years shown side by side. */
  timeline(stops: Stop[], current: number, sides: [number, number] | null = null) {
    this.stops = stops;
    this.current = current;
    this.sides = sides;
    this.line.replaceChildren(...stops.map((s, i) => {
      const b = button('', '', () => this.onStop(i));
      b.append(el('b', '', s.year), el('span', '', s.name));
      if (i === current || sides?.includes(i)) b.setAttribute('aria-current', 'step');
      return b;
    }));
  }
  at(current: number, sides: [number, number] | null = null) { if (current !== this.current || String(sides) !== String(this.sides)) this.timeline(this.stops, current, sides); }

  /** A short line about loading, never part of the story. */
  note(message: string | null) { this.notice.textContent = message ?? ''; }

  /** Words pinned to a place on the map. */
  tag(id: string, at: Place | null, write: () => string = () => '', cls = '') {
    let tag = this.tags.get(id);
    if (!at) { tag?.el.remove(); this.tags.delete(id); return; }
    if (!tag) {
      tag = { el: el('div', ''), at, write };
      this.tagBox.append(tag.el);
      this.tags.set(id, tag);
    }
    tag.at = at;
    tag.write = write;
    tag.el.className = `tag ${cls}`;
    const html = write();
    if (tag.el.innerHTML !== html) tag.el.innerHTML = html;
  }
  /** Removes every name from the map, or those whose id starts a certain way. */
  untag(prefix = '') { [...this.tags.keys()].filter((id) => id.startsWith(prefix)).forEach((id) => this.tag(id, null)); }

  /** Room the words need, so the camera composes around them. */
  padding(): Padding {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (w < 760 || w < h) return { top: 70, bottom: Math.round(h * 0.46), left: 16, right: 16 };
    const words = Math.round(this.panel.offsetWidth + w * 0.05), edge = Math.round(w * 0.04);
    return this.lang === 'ar' ? { top: 80, bottom: 120, left: edge, right: words } : { top: 80, bottom: 120, left: words, right: edge };
  }

  frame(map: Stage) {
    for (const { el: e, at } of this.tags.values()) {
      const p = map.project(typeof at === 'function' ? at() : at);
      e.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
    const seen = map.seen(), mpp = metresPerPixel(seen.center[1], seen.zoom), room = Math.min(this.root.clientWidth * 0.13, 180);
    const n = [50_000, 20_000, 10_000, 5000, 2000, 800, 400, 200, 100, 50].find((m) => m / mpp <= room) ?? 50;
    if (this.steps !== `${n}`) {
      this.steps = `${n}`;
      this.scale.replaceChildren(el('span', '', n < 1000 ? this.t('m', { n }) : this.t('km', { n: n / 1000 })), el('i', ''));
    }
    (this.scale.lastElementChild as HTMLElement).style.width = `${(n / mpp).toFixed(1)}px`;
  }
}
