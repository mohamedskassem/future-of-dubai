import type { compare, Style, summarise } from './inventory';

export interface View { name: string; center: [number, number]; zoom: number; pitch: number; bearing: number }
export interface Shot extends View { year: number; image: string; complete: boolean }
export interface TileInfo { id: string; bounds?: number[]; minzoom?: number; maxzoom?: number; layers: string[]; error?: string }

const safe = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (xs: string[]) => (xs.length ? xs.map(safe).join(', ') : 'none');

type Findings = { made: string; summaries: Record<string, ReturnType<typeof summarise>>; changes: Record<string, ReturnType<typeof compare>>; tiles: TileInfo[]; styles: Record<string, Style> };

/** One page to read, with the full data inside it for the next step of the build. */
export function report(found: Findings, shots: Shot[], token: string) {
  const data = JSON.stringify({ ...found, shots: shots.map(({ image: _, ...s }) => s) }).split(token).join('').replace(/</g, '\\u003c');
  const years = Object.entries(found.summaries).map(([y, s]) => `<section><h2>${y}: ${safe(s.name)}</h2><p>${s.layers} layers (${Object.entries(s.byType).map(([t, n]) => `${n} ${t}`).join(', ')}). Last changed ${safe(s.modified.slice(0, 10))}.</p>
<dl><dt>Built on</dt><dd>${list(s.imports)}</dd><dt>3D layers</dt><dd>${list(s.three)}</dd><dt>Models in the style</dt><dd>${list(s.models)}</dd><dt>Metro, bridges, districts</dt><dd>${list(s.topical)}</dd><dt>Hidden layers</dt><dd>${list(s.hidden)}</dd><dt>Tilesets</dt><dd>${list(s.tilesets)}</dd></dl>
<div class="shots">${shots.filter((x) => String(x.year) === y).map((x) => `<figure><img alt="${safe(x.name)}" src="${x.image}"><figcaption>${safe(x.name)}${x.complete ? '' : ' (still loading after 40 seconds)'}<br><small>${x.center.map((c) => c.toFixed(5)).join(', ')} · zoom ${x.zoom.toFixed(1)} · pitch ${x.pitch} · bearing ${x.bearing}</small></figcaption></figure>`).join('')}</div></section>`).join('');
  const diffs = Object.entries(found.changes).map(([k, c]) => `<tr><td>${k}</td><td>${c.added.length}</td><td>${c.removed.length}</td><td>${c.changed.length}</td><td>${list(c.tilesetsAdded)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Basemap audit</title>
<style>body{margin:0;padding:4vw;background:#0f1638;color:#f1eee6;font:16px/1.5 system-ui}section{margin-top:56px}h1,h2{line-height:1.15}dl{display:grid;grid-template-columns:12em 1fr;gap:6px 20px}dt{color:#b9c1ea}dd{margin:0;overflow-wrap:anywhere}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:20px}figure{margin:0}img{width:100%;display:block}small,figcaption{color:#b9c1ea}td,th{text-align:start;padding:8px 20px 8px 0;vertical-align:top}</style>
<h1>Basemap audit</h1><p>Read-only. Made ${safe(found.made.slice(0, 16).replace('T', ' '))} UTC from the five Future of Dubai styles.</p>
<table><tr><th>Years</th><th>Layers added</th><th>Removed</th><th>Changed</th><th>New tilesets</th></tr>${diffs}</table>${years}
<script type="application/json" id="audit">${data}</script></html>`;
}
