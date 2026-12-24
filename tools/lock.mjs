// Puts the site behind a password. Reads the one-file build (dist-locked/index.html), compresses and encrypts it with a key
// made from SITE_PASSWORD, and writes dist/: a small page that asks for the password, and the encrypted site beside it.
// What is published can only be read with the password. It is one shared password, not accounts, and it is only as strong
// as the password is long: the encrypted file is public, so short or common passwords can be guessed by trying them.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const ROUNDS = 600_000;
const password = process.env.SITE_PASSWORD ?? '';
if (password.length < 10) { console.error('SITE_PASSWORD must be at least 10 characters. A phrase of four or more words is better.'); process.exit(1); }

const page = gzipSync(readFileSync('dist-locked/index.html'), { level: 9 });
const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, page));

const door = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0f1638">
<title>The Future of Dubai</title>
<style>
html, body { height: 100%; margin: 0; }
body { display: grid; place-items: center; background: #0f1638; color: #f1eee6; font: 16px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif; }
form { width: min(340px, 86vw); }
h1 { font-size: 24px; font-weight: 600; margin: 0 0 22px; }
label { display: block; font-size: 14px; color: #b9bdd3; margin-bottom: 6px; }
input[type=password] { box-sizing: border-box; width: 100%; height: 46px; padding: 0 14px; border-radius: 8px; border: 1px solid rgb(241 238 230 / .4); background: rgb(241 238 230 / .08); color: inherit; font: inherit; }
input[type=password]:focus-visible, button:focus-visible { outline: 2px solid #f1eee6; outline-offset: 2px; }
.keep { display: flex; align-items: center; gap: 8px; margin: 14px 0 0; color: #b9bdd3; }
.keep input { width: 16px; height: 16px; margin: 0; }
button { margin-top: 18px; min-height: 46px; padding: 0 26px; border: 0; border-radius: 23px; background: #f1eee6; color: #0f1638; font: inherit; font-weight: 600; cursor: pointer; }
button:disabled { opacity: .6; cursor: default; }
[role=alert] { min-height: 1.5em; margin: 14px 0 0; color: #ff9d9d; font-size: 14px; }
</style>
</head>
<body>
<form hidden>
<h1></h1>
<label for="pw"></label>
<input id="pw" type="password" autocomplete="current-password" required>
<label class="keep"><input id="keep" type="checkbox"><span></span></label>
<button></button>
<p role="alert"></p>
</form>
<script>
(async () => {
  const WORDS = {
    en: { title: 'The Future of Dubai', pw: 'Password', keep: 'Remember on this device', open: 'Open', opening: 'Opening…', wrong: 'That password isn’t right.', offline: 'The page couldn’t load. Check your connection and try again.', old: 'This browser is too old to open this page.' },
    ar: { title: 'مستقبل دبي', pw: 'كلمة المرور', keep: 'تذكّرني على هذا الجهاز', open: 'افتح', opening: 'جارٍ الفتح…', wrong: 'كلمة المرور غير صحيحة.', offline: 'تعذّر تحميل الصفحة. تحقّق من اتصالك وحاول مرة أخرى.', old: 'هذا المتصفح قديم ولا يستطيع فتح هذه الصفحة.' },
  };
  const store = (s) => ({ get: (k) => { try { return s.getItem(k); } catch { return null; } }, set: (k, v) => { try { s.setItem(k, v); } catch { /* lasts for this visit */ } }, drop: (k) => { try { s.removeItem(k); } catch { /* nothing to drop */ } } });
  const here = store(sessionStorage), kept = store(localStorage), KEY = 'fod.key';
  const asked = new URLSearchParams(location.search).get('lang') ?? kept.get('lang') ?? navigator.language;
  const lang = asked.startsWith('ar') ? 'ar' : 'en', t = WORDS[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t.title;
  const form = document.querySelector('form'), input = form.querySelector('#pw'), keep = form.querySelector('#keep'), go = form.querySelector('button'), alert = form.querySelector('[role=alert]');
  form.querySelector('h1').textContent = t.title;
  form.querySelector('label').textContent = t.pw;
  form.querySelector('.keep span').textContent = t.keep;
  go.textContent = t.open;
  const b64 = { to: (bytes) => btoa(String.fromCharCode(...bytes)), from: (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) };
  let sealed;
  const fetched = () => (sealed ??= fetch('site.bin').then((r) => { if (!r.ok) throw new Error('offline'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)).catch((e) => { sealed = undefined; throw e; }));
  /** Opens the site with a key, or throws if the key is wrong. */
  async function open(raw) {
    const all = await fetched(), key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(16, 28) }, key, all.slice(28));
    const html = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    document.open();
    document.write(html);
    document.close();
  }
  async function keyFrom(password) {
    const all = await fetched(), base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: all.slice(0, 16), iterations: ${ROUNDS}, hash: 'SHA-256' }, base, 256));
  }
  if (!window.crypto?.subtle || !window.DecompressionStream) { form.hidden = false; input.disabled = go.disabled = true; alert.textContent = t.old; return; }
  // A visitor who has already opened it here goes straight in. A key from before the password changed is thrown away.
  const saved = here.get(KEY) ?? kept.get(KEY);
  if (saved) { try { await open(b64.from(saved)); return; } catch (e) { if (e.message !== 'offline') { here.drop(KEY); kept.drop(KEY); } } }
  form.hidden = false;
  input.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    go.textContent = t.opening;
    alert.textContent = '';
    try {
      const raw = await keyFrom(input.value);
      here.set(KEY, b64.to(raw));
      if (keep.checked) kept.set(KEY, b64.to(raw));
      await open(raw);
    } catch (err) {
      here.drop(KEY); kept.drop(KEY);
      alert.textContent = err.message === 'offline' ? t.offline : t.wrong;
      go.disabled = false;
      go.textContent = t.open;
      input.select();
    }
  };
})();
</script>
</body>
</html>
`;

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
writeFileSync('dist/index.html', door);
writeFileSync('dist/site.bin', Buffer.concat([salt, iv, sealed]));
console.log(`dist/: the password page (${(door.length / 1024).toFixed(1)} kB) and the encrypted site (${(sealed.length / 1e6).toFixed(2)} MB)`);
