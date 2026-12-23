import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url)), pkg = JSON.parse(readFileSync(at('./package.json'), 'utf8')) as { version: string; labverse: { updateRepo: string } };

// development only: lets the running page write a picture into .toolchain/shots
const saver = { name: 'labverse-shots', apply: 'serve' as const, configureServer(v: any) { v.middlewares.use('/__shot', (q: any, r: any) => { const n = String(q.url).replace(/[^\w.-]/g, ''), b: Buffer[] = []; q.on('data', (c: Buffer) => b.push(c)).on('end', () => { writeFileSync(`.toolchain/shots/${n}`, Buffer.concat(b)); r.end('ok'); }); }); } };

// While developing, labs run from their source. In a build they are packages of their own (tools/labs.mjs) and the
// shell must not contain a single line of them.
const ids = readdirSync(at('./src/labs')).filter((d) => existsSync(at(`./src/labs/${d}/module.json`)));
const labs = (serve: boolean) => ({ name: 'labverse-labs', resolveId: (id: string) => (id === 'virtual:labs' ? '\0labs' : undefined), load(id: string) {
  if (id !== '\0labs') return; if (!serve) return 'export default null;';
  const info = ids.map((d) => { const m = JSON.parse(readFileSync(at(`./src/labs/${d}/module.json`), 'utf8')); return { ...m, api: 1, entry: '', styles: [], cover: 'cover.webp', size: 0, transfer: 0, manifest: 'source', sha256: '' }; });
  return `export default { info: ${JSON.stringify(info)}, load: { ${ids.map((d) => `${JSON.stringify(d)}: () => import('/src/labs/${d}/index.ts')`).join(', ')} } };`;
}, configureServer(v: any) { v.middlewares.use((q: any, r: any, next: () => void) => { const m = /^\/labs\/([\w-]+)\/[\d.]+\/cover\.webp/.exec(q.url); if (!m) return next(); r.setHeader('Content-Type', 'image/webp'); r.end(readFileSync(at(`./src/labs/${m[1]}/cover.webp`))); }); } });

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [saver, labs(command === 'serve' && !process.env.VITEST), react()],
  resolve: { alias: { '@sdk': at('./src/sdk/index.ts') } },
  define: { __APP_VERSION__: JSON.stringify(process.env.LV_CORE ?? pkg.version), __UPDATE_REPO__: JSON.stringify(pkg.labverse.updateRepo) },
  // the toolchain and native folders hold thousands of unrelated HTML and source files
  optimizeDeps: { entries: ['index.html'], include: ['three', 'three/examples/jsm/utils/BufferGeometryUtils.js', 'three/examples/jsm/geometries/RoundedBoxGeometry.js', 'pdfjs-dist'] },
  server: { watch: { ignored: ['**/.toolchain/**', '**/android/**', '**/dist/**'] } },
  worker: { format: 'es' as const },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 90000, maxWorkers: 4, exclude: ['.toolchain/**', 'node_modules/**', 'android/**'] },
}));
