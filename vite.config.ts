import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Packs the studio page, its data and Mapbox GL JS into one file that opens with a double click. */
const oneFile = (): Plugin => ({
  name: 'one-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.fileName.endsWith('.html'));
    if (page?.type !== 'asset') throw new Error('No page to pack');
    let css = '', js = '';
    for (const [name, f] of Object.entries(bundle)) {
      if (f === page) continue;
      if (f.type === 'chunk') js += f.code;
      else if (name.endsWith('.css')) css += String(f.source);
      delete bundle[name];
    }
    const script = (code: string) => `<script>${code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;
    const names = ['city'];
    const data = names.map((name) => `<script type="application/json" id="data-${name}">${readFileSync(`public/data/${name}.json`, 'utf8').replace(/</g, '\\u003c')}</script>`).join('');
    const html = String(page.source).replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
    page.source = html
      .replace('</head>', () => `<style>${css}</style></head>`)
      .replace('</body>', () => `${data}${script(readFileSync('node_modules/mapbox-gl/dist/mapbox-gl.js', 'utf8').replace(/\/\/# sourceMappingURL.*/, ''))}${script(js)}</body>`);
  },
});

/** The rig's map library starts its worker from two files of its own, which have to sit beside the page. */
const rigWorker = (): Plugin => ({
  name: 'rig-worker',
  generateBundle() {
    for (const fileName of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) this.emitFile({ type: 'asset', fileName, source: readFileSync(`node_modules/maplibre-gl/dist/${fileName}`) });
  },
});

/**
 * build: the site. build --mode rig: motion test with no basemap. build --mode studio: one file for Pixonal to open.
 * build --mode locked: the site as one file, which tools/lock.mjs then encrypts behind a password.
 */
export default defineConfig(({ mode }) => {
  const studio = mode === 'studio' || mode === 'locked';
  return {
    base: './',
    publicDir: studio ? false : 'public',
    plugins: studio ? [oneFile()] : mode === 'rig' ? [rigWorker()] : [],
    // The rig's map library loads its worker by relative address, which pre-bundling breaks.
    optimizeDeps: { exclude: ['maplibre-gl'] },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 2500,
      outDir: { rig: 'dist-rig', studio: 'dist-studio', locked: 'dist-locked' }[mode] ?? 'dist',
      assetsInlineLimit: studio ? 1e8 : 4096,
      cssCodeSplit: !studio,
      rollupOptions: {
        input: { rig: 'rig.html', studio: 'studio.html' }[mode] ?? 'index.html',
        ...(studio && { external: ['mapbox-gl'], output: { format: 'iife' as const, globals: { 'mapbox-gl': 'mapboxgl' } } }),
      },
    },
  };
});
