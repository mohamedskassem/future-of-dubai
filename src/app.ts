import logo from './brand/rta-logo.png?inline';
import './ui/style.css';
import { CHAPTERS } from './chapters';
import { load, type City } from './city/data';
import { text, type Lang } from './i18n';
import { Director, frameOf } from './map/camera';
import { Overlays } from './map/overlays';
import { Stage, type MakeMap } from './map/stage';
import { Tour } from './tour';
import { Hud } from './ui/hud';

const params = new URLSearchParams(location.search);
// Storage can be switched off or blocked; the choice then lasts for this visit only.
const remembered = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
const remember = (lang: Lang) => { try { localStorage.setItem('lang', lang); } catch { /* see above */ } };
export const language = (): Lang => ((params.get('lang') ?? remembered() ?? navigator.language).startsWith('ar') ? 'ar' : 'en');

export const app = document.getElementById('app')!;
export const veil = document.createElement('div');
veil.className = 'veil';
app.append(veil);

/** Shown while the city loads, and if it can't. */
export function cover(key: 'loading' | 'error' | 'token') {
  const lang = language();
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  veil.classList.toggle('failed', key !== 'loading');
  veil.classList.remove('off');
  veil.innerHTML = '<p role="status"></p><i></i>';
  veil.firstElementChild!.textContent = text(lang, key);
  if (key === 'error') {
    const b = document.createElement('button');
    b.textContent = text(lang, 'retry');
    b.onclick = () => location.reload();
    veil.append(b);
  }
}

/** Starts the experience on maps made by `make`. `lit` says whether those maps have 3D lighting, which layers must glow through. */
export async function begin(make: MakeMap, lit: boolean) {
  cover('loading');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const host = Object.assign(document.createElement('div'), { id: 'map' });
  host.setAttribute('role', 'application');
  host.setAttribute('aria-label', text(language(), 'stage'));
  app.prepend(host);
  let city: City;
  try { city = await load<City>('city'); } catch (e) { console.error(e); host.remove(); cover('error'); return; }
  const overlays = new Overlays(city, lit), stage = new Stage(host, make), hud = new Hud(app, language());
  hud.brand = logo;
  hud.setLanguage(hud.lang);
  stage.onSheet = (map, on) => (on ? overlays.attach(map as never) : overlays.detach(map as never));
  const opening = frameOf(city.stations.filter((s) => s.id !== 'expo-city-dubai' && s.id !== 'jumeirah-golf-estates').map((s) => s.at), stage.size(), hud.padding());
  try { await stage.open(2026, opening); } catch (e) {
    console.error(e);
    host.remove();
    hud.root.remove();
    cover('error');
    return;
  }
  const director = new Director(stage, opening, calm), tour = new Tour(city, stage, overlays, director, hud, calm, CHAPTERS);
  hud.onLanguage = (lang) => { remember(lang); hud.setLanguage(lang); stage.speak(lang); host.setAttribute('aria-label', text(lang, 'stage')); tour.refresh(); };
  // ?mode=projects opens the list of projects. ?at=blue.2 opens a step by the chapter's name, ?at=3.2 by its place in the story.
  if (params.get('mode') === 'projects') { tour.mode = 'projects'; hud.setMode('projects'); }
  const [name = '', step = '1'] = (params.get('at') ?? '').split('.'), story = CHAPTERS.flatMap((x, i) => (x.only === 'projects' ? [] : [i]));
  const first = CHAPTERS.findIndex((x) => x.only === (tour.mode === 'projects' ? 'projects' : 'story')), named = CHAPTERS.findIndex((x) => x.id === name);
  const c = named >= 0 ? named : name && Number(name) ? story[Math.min(story.length, Math.max(1, Number(name))) - 1]! : first;
  tour.start(c, Math.min(Math.max(1, Number(step) || 1), CHAPTERS[c]!.beats.length) - 1);
  let last = performance.now();
  const frame = (now: number) => {
    // The first frame can carry a time from before the loop started, which must not run things backwards.
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    tour.frame(dt);
    director.update(dt);
    overlays.frame(dt);
    stage.repaint();
    hud.frame(stage);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  veil.classList.add('off');
  if (import.meta.env.DEV || params.has('debug')) Object.assign(window, { tour });
}
