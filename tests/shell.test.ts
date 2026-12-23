// The shell around the labs: which lab version may run, what a catalogue may contain, and the rule that keeps labs apart.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { choose, readCatalog, readManifest } from '../src/state/labs';
import { readRecord } from '../src/state/files';
import type { Install } from '../src/state/sysdb';
import { readRelease } from '../src/state/update';
import { bytes, inRange, newer } from '../src/state/version';

const H = 'a'.repeat(64), man = (o: object = {}) => ({ id: 'electronics', version: '1.1.0', name: 'E', api: 1, core: '>=1.1.0 <2.0.0', entry: 'index.js', styles: ['a.css'], files: [{ path: 'index.js', size: 3, sha256: H, group: 'app' }, { path: 'a.css', size: 2, sha256: H, group: 'app' }], ...o }) as any;
const inst = (version: string, o: object = {}, m: object = {}): Install => ({ key: `electronics@${version}`, id: 'electronics', version, manifest: man({ version, ...m }), ready: true, at: 0, ...o });

describe('versions', () => {
  it('orders them by number, not by letters', () => { expect(newer('1.10.0', '1.9.3')).toBe(true); expect(newer('1.9.3', '1.10.0')).toBe(false); expect(newer('1.1.0', '1.1.0')).toBe(false); expect(newer('1.1.0', '1.1.0-beta')).toBe(true); });
  it.each([['1.1.0', '>=1.1.0 <2.0.0', true], ['1.0.9', '>=1.1.0 <2.0.0', false], ['2.0.0', '>=1.1.0 <2.0.0', false], ['1.5.0', '1.5.0', true], ['1.5.1', '=1.5.0', false], ['1.5.0', '', false], ['1.5.0', '^1.0.0', false], ['1.5.0', '>=1.0.0 garbage', false]])('%s in "%s" is %s', (v, r, ok) => expect(inRange(v, r)).toBe(ok));
  it('sizes are readable', () => { expect(bytes(900)).toBe('900 B'); expect(bytes(1.85e6)).toBe('1.9 MB'); });
});
describe('choosing an installed lab', () => {
  it('takes the newest complete one that fits', () => expect(choose([inst('1.1.0'), inst('1.3.0'), inst('1.2.0')], 'electronics', '1.1.0')?.version).toBe('1.3.0'));
  it('never one that is half downloaded, known to be bad, or made for another core', () => {
    expect(choose([inst('1.1.0'), inst('1.4.0', { ready: false }), inst('1.3.0', { bad: 'x' }), inst('1.5.0', {}, { core: '>=1.9.0' }), inst('1.6.0', {}, { api: 2 })], 'electronics', '1.1.0')?.version).toBe('1.1.0');
    expect(choose([inst('1.4.0', { ready: false })], 'electronics', '1.1.0')).toBeNull(); expect(choose([inst('1.1.0')], 'physics', '1.1.0')).toBeNull();
  });
});
describe('catalogue and manifest', () => {
  const line = { id: 'electronics', version: '1.1.0', name: 'E', manifest: 'electronics/1.1.0/manifest.json', core: '>=1.1.0', sha256: H, size: 5 };
  it('skips entries it cannot trust and keeps the rest', () => expect(readCatalog({ v: 1, labs: [line, { ...line, id: '../x' }, { ...line, version: '1' }, { ...line, sha256: 'zz' }, null] }).labs.length).toBe(1));
  it('refuses something that is not a catalogue', () => { for (const x of [null, {}, { v: 2, labs: [] }, '<html>']) expect(() => readCatalog(x)).toThrow(); });
  it('accepts a good manifest', () => expect(readManifest(man(), man()).files.length).toBe(2));
  it.each([['leaving its folder', '../sw.js'], ['an absolute path', '/index.html'], ['another host', 'https://x.test/a.js'], ['a query', 'a.js?x']])('refuses a file path %s', (_n, path) => expect(() => readManifest(man({ files: [{ path, size: 1, sha256: H, group: 'app' }] }), man())).toThrow());
  it('refuses a manifest without its entry, or of another version', () => { expect(() => readManifest(man({ entry: 'no.js' }), man())).toThrow(); expect(() => readManifest(man({ version: '1.2.0' }), { id: 'electronics', version: '1.1.0' })).toThrow(); });
  it('refuses release data without a version', () => { expect(() => readRelease({})).toThrow(); expect(readRelease({ version: '1.2.0', api: 1, records: 1, notes: ['a'], date: '2026-12-23' }).version).toBe('1.2.0'); });
  it('a project written before labs existed belongs to electronics', () => { const r = readRecord({ v: 1, id: 'p1', name: 'เก่า', bench: {}, created: 1, updated: 2 }); expect(r.lab ?? 'electronics').toBe('electronics'); expect(() => readRecord({ nothing: 1 })).toThrow(); });
});

describe('the wall between shell and labs', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; }), root = resolve('src'), labs = join(root, 'labs');
  const imports = (f: string) => [...readFileSync(f, 'utf8').matchAll(/(?:^|[;\n])\s*(?:import|export)\s+(type\s)?[^;'"]*?from\s+'([^']+)'|(?:^|[;\n])\s*import\s+'([^']+)'|import\('([^']+)'\)/g)].map((m) => ({ type: !!m[1], to: m[2] ?? m[3] ?? m[4] })), inside = (f: string, to: string, d: string) => to.startsWith('.') && !relative(d, resolve(dirname(f), to)).startsWith('..');
  it('finds imports at all', () => expect(walk(labs).flatMap(imports).length).toBeGreaterThan(100));
  it('a lab reaches only its own files, the SDK and packages', () => { const bad = readdirSync(labs).flatMap((id) => walk(join(labs, id)).flatMap((f) => imports(f).filter((i) => i.to.startsWith('.') && !inside(f, i.to, join(labs, id))).map((i) => `${relative(root, f)} -> ${i.to}`))); expect(bad).toEqual([]); });
  it('the shell reaches no lab, and none of the large packages', () => { const bad = walk(root).filter((f) => !f.startsWith(labs)).flatMap((f) => imports(f).filter((i) => inside(f, i.to, labs) || /^(three|pdfjs-dist)/.test(i.to)).map((i) => `${relative(root, f)} -> ${i.to}`)); expect(bad).toEqual([]); });
  it('circuit and solver code stays free of the interface, so it runs in a worker', () => { const bad = ['core', 'engine'].flatMap((d) => walk(join(labs, 'electronics', d))).flatMap((f) => imports(f).filter((i) => !i.type && /^(@sdk|react|zustand|three)/.test(i.to)).map((i) => `${relative(root, f)} -> ${i.to}`)); expect(bad).toEqual([]); });
});
