// Builds each lab in src/labs into a package of its own: <out>/labs/<id>/<version>/ with a manifest that lists every
// file with its size and SHA-256, and <out>/labs/index.json that lists the labs.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

export const sha = (d) => createHash('sha256').update(d).digest('hex');
export const walk = (dir, base = '') => readdirSync(join(dir, base)).flatMap((f) => { const p = base ? `${base}/${f}` : f; return statSync(join(dir, p)).isDirectory() ? walk(dir, p) : [p]; }).sort();
/** bytes over the network; text and WASM travel compressed, pictures and fonts are compressed already */
export const wire = (path, d) => (/\.(m?js|css|html|json|wasm|txt|svg|webmanifest)$/.test(path) ? gzipSync(d, { level: 6 }).length : d.length);
export const labIds = () => readdirSync('src/labs').filter((d) => existsSync(`src/labs/${d}/module.json`));

/** names a lab may take from the running page instead of bringing its own copy */
export function sdkNames() { const s = readFileSync('src/sdk/index.ts', 'utf8'), out = []; for (const m of s.matchAll(/^export \{([^}]*)\} from/gm)) for (const x of m[1].split(',')) { const n = x.trim(); if (!n || n.startsWith('type ')) continue; out.push(n.split(/\s+as\s+/).pop()); } return out; }
async function host() {
  const names = { react: Object.keys(await import('react')), 'react/jsx-runtime': Object.keys(await import('react/jsx-runtime')), '@sdk': sdkNames() };
  return { name: 'labverse-host', enforce: 'pre', resolveId: (id) => (id in names ? `\0host:${id}` : id === 'react-dom' || id === 'react/jsx-dev-runtime' ? (() => { throw new Error(`a lab may not import ${id}`); })() : undefined),
    load(id) { if (!id.startsWith('\0host:')) return; const k = id.slice(6), n = names[k].filter((x) => x !== 'default' && /^[A-Za-z_$][\w$]*$/.test(x)); return `const m = globalThis.__LABVERSE__[${JSON.stringify(k)}];\nexport default m.default ?? m;\n${n.map((x) => `export const ${x} = m[${JSON.stringify(x)}];`).join('\n')}`; } };
}

export async function buildLab(id, out, over = {}) {
  const src = `src/labs/${id}`, info = { ...JSON.parse(readFileSync(`${src}/module.json`, 'utf8')), ...over }, dir = join(out, 'labs', id, info.version); if (info.id !== id) throw new Error(`${src}/module.json has id ${info.id}`);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  await build({ configFile: false, root: process.cwd(), base: './', publicDir: false, logLevel: 'warn', plugins: [await host(), react()], worker: { format: 'es' },
    // a lab must not know which shell it was built beside, or every release of the shell would change it
    define: { __APP_VERSION__: '__a_lab_must_not_use_the_shell_version__' },
    build: { target: 'es2022', outDir: resolve(dir), emptyOutDir: false, assetsDir: '.', chunkSizeWarningLimit: 1500, modulePreload: { polyfill: false }, assetsInlineLimit: 2048,
      rollupOptions: { input: { index: resolve(`${src}/index.ts`) }, preserveEntrySignatures: 'strict', output: { entryFileNames: 'index.js', chunkFileNames: '[name]-[hash].js', assetFileNames: '[name]-[hash][extname]' } } } });
  copyFileSync(`${src}/cover.webp`, join(dir, 'cover.webp'));
  const { match = {}, ...about } = info, group = (p) => Object.keys(match).find((k) => new RegExp(match[k]).test(p)) ?? 'app';
  const files = walk(dir).filter((p) => p !== 'manifest.json').map((path) => { const d = readFileSync(join(dir, path)); return { path, size: d.length, sha256: sha(d), group: group(path), wire: wire(path, d) }; });
  const m = { ...about, api: 1, entry: 'index.js', styles: files.filter((f) => /^index-.*\.css$/.test(f.path)).map((f) => f.path), cover: 'cover.webp', size: files.reduce((s, f) => s + f.size, 0), transfer: files.reduce((s, f) => s + f.wire, 0), files: files.map(({ wire: _, ...f }) => f) };
  const text = JSON.stringify(m, null, 1); writeFileSync(join(dir, 'manifest.json'), text);
  const { files: _, ...line } = m; return { ...line, manifest: `${id}/${m.version}/manifest.json`, sha256: sha(text) };
}
export async function buildLabs(out, over = {}) {
  const labs = []; for (const id of labIds()) labs.push(await buildLab(id, out, over[id])); mkdirSync(join(out, 'labs'), { recursive: true }); writeFileSync(join(out, 'labs/index.json'), JSON.stringify({ v: 1, labs }, null, 1)); return labs;
}
