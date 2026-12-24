import 'mapbox-gl/dist/mapbox-gl.css';
import './ui/studio.css';
import { app, veil } from './app';
import { audit } from './audit/run';
import { allowFromDisk } from './map/fromDisk';
import { play } from './map/mapbox';
import { BASEMAPS } from './map/styles';

/**
 * A single file to open on a Pixonal computer. It asks for a public Mapbox token, keeps it in that browser,
 * and sends it to Mapbox only. From there it opens the tour on the real basemaps or audits them.
 */
const KEY = 'khayt.mapbox-token';
const store = {
  get: () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } },
  set: (v: string) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* lasts for this visit */ } },
};
let token = store.get();

async function problem(t: string): Promise<string> {
  if (t.startsWith('sk.')) return 'That is a secret token. Use a public one, which starts with pk.';
  if (!t.startsWith('pk.')) return 'A public Mapbox token starts with pk.';
  for (const [year, url] of Object.entries(BASEMAPS)) {
    let status = 0;
    try { status = (await fetch(`https://api.mapbox.com/styles/v1/${url.slice(16)}?access_token=${encodeURIComponent(t)}`)).status; } catch { /* status stays 0 */ }
    if (status === 0) return 'Mapbox refused the token or couldn’t be reached. Check the token and your connection.';
    if (status === 401) return 'Mapbox doesn’t recognise this token.';
    if (status !== 200) return `This token can’t open the ${year} style (error ${status}). Use a token from the pixonal account with the styles:read scope and no URL restriction.`;
  }
  // A token can open a style and still be refused its map tiles, which leaves the map empty.
  let tiles = 0;
  try { tiles = (await fetch(`https://api.mapbox.com/v4/mapbox.mapbox-streets-v8.json?secure&access_token=${encodeURIComponent(t)}`)).status; } catch { /* status stays 0 */ }
  if (tiles !== 200) return 'This token opens the styles but Mapbox refuses it the map tiles. Create a public token with every default public scope left ticked: styles:tiles is the one that is missing.';
  return '';
}

function setup(message = '') {
  veil.className = 'veil studio';
  veil.innerHTML = `<form><h1>The Future of Dubai</h1>
<p>Runs on your own Mapbox basemaps. It needs a public token from the pixonal Mapbox account.</p>
<label for="token">Public Mapbox token</label><input id="token" autocomplete="off" spellcheck="false" placeholder="pk.">
<p class="s">Kept in this browser and sent only to Mapbox.</p><p class="bad" role="alert"></p><button>Open the basemaps</button></form>`;
  const form = veil.querySelector('form')!, input = form.querySelector('input')!, bad = form.querySelector('.bad')!, go = form.querySelector('button')!;
  bad.textContent = message;
  input.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    bad.textContent = '';
    go.textContent = 'Checking all five styles';
    const t = input.value.trim(), wrong = await problem(t);
    go.disabled = false;
    go.textContent = 'Open the basemaps';
    if (wrong) { bad.textContent = wrong; return; }
    store.set((token = t));
    choose();
  };
}

function choose() {
  veil.className = 'veil studio';
  veil.innerHTML = `<div class="pick"><h1>All five basemaps open</h1>
<button id="play"><b>Open the tour</b><span>On your basemaps, 2026 to 2032, as one story or project by project. Drag the map at any time to look around.</span></button>
<button id="audit"><b>Audit the basemaps</b><span>Reads every layer and photographs the places in the brief. Takes a few minutes and changes nothing.</span></button>
<button id="forget">Remove the token from this browser</button></div>`;
  veil.querySelector<HTMLElement>('#play')!.onclick = () => { veil.className = 'veil'; void allowFromDisk().then(() => play(token)); };
  veil.querySelector<HTMLElement>('#audit')!.onclick = () => void runAudit();
  veil.querySelector<HTMLElement>('#forget')!.onclick = () => { store.set((token = '')); setup(); };
}

async function runAudit() {
  veil.className = 'veil studio working';
  veil.innerHTML = '<div class="pick"><h1>Auditing the basemaps</h1><p role="status"></p><progress max="1" value="0"></progress><p class="s">Keep this tab in front, or the browser pauses the map.</p></div>';
  const stage = Object.assign(document.createElement('div'), { id: 'map' }), line = veil.querySelector('[role=status]')!, bar = veil.querySelector('progress')!;
  app.prepend(stage);
  try {
    await allowFromDisk();
    const html = await audit(token, stage, (text, done) => { line.textContent = text; bar.value = done; });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    veil.innerHTML = '<div class="pick"><h1>The audit is ready</h1><p>Save it, look through the captures, then attach the file in our chat. It holds the definitions of your five styles, and no token.</p><a class="save" download="basemap-audit.html">Save basemap-audit.html</a><button id="back">Back</button></div>';
    veil.querySelector('a')!.href = url;
  } catch (e) {
    console.error(e);
    veil.innerHTML = '<div class="pick"><h1>The audit stopped</h1><p></p><button id="back">Back</button></div>';
    veil.querySelector('p')!.textContent = `Mapbox answered: ${(e as Error).message}. Nothing was changed. Try again, or send me this message.`;
  }
  stage.remove();
  veil.querySelector<HTMLElement>('#back')!.onclick = choose;
}

// A token saved earlier may have been removed since, so check it before saying anything opens.
if (!token) setup();
else {
  veil.className = 'veil studio';
  veil.innerHTML = '<div class="pick"><p role="status">Opening your basemaps</p></div>';
  void problem(token).then((wrong) => (wrong ? setup(wrong) : choose()));
}
