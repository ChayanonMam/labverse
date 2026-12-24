// Saving, importing, reporting, updating and advice: everything around the simulation.
import { describe, expect, it } from 'vitest';
import { checkBench } from '../src/labs/electronics/core/checks';
import { defaultBench } from '../src/labs/electronics/core/types';
import { CABLE_ENDS } from '../src/labs/electronics/core/points';
import { pdfFromJpegs } from '../src/labs/electronics/report/pdf';
import { toCsv, wiring } from '../src/labs/electronics/report/report';
import { LIBRARY } from '../src/labs/electronics/exp/library';
import { finalStage, seedBench } from '../src/labs/electronics/exp/format';
import { FORMAT, newProject, readProject } from '../src/labs/electronics/state/project';
import { parseRelease } from '../src/state/native-update';
import { newer } from '../src/state/version';
import { parseValue } from '../src/labs/electronics/ui/Sheet';
import { cutoff } from '../src/labs/electronics/ui/Book';
import { buildDeck } from '../src/labs/electronics/core/netlist';

const rich = () => { const e = LIBRARY[17], p = newProject({ name: 'ทดสอบ', exp: e.id, mode: 'guided', bench: seedBench(e.stages, finalStage(e)) }); p.bench.scope.power = true; p.bench.scope.ch[1].vdiv = 0.05; p.bench.gen.ch[0].freq = 1234.5; p.bench.place.meter.x += 3; p.bench.parts[0].damaged = 'กระแสเกิน'; p.notes = 'บันทึก "ทดสอบ", ก,ข'; p.rows = [{ id: 'r1', t: 1, label: 'แรงดัน, ขาออก', value: 4.95, unit: 'V', source: 'sim', theory: 5, note: '=1+1' }, { id: 'r2', t: 2, label: 'ของจริง', value: 4.9, unit: 'V', source: 'real', theory: 5, note: '', hand: true }]; p.camera = { mode: 'focus', focus: 'scope', target: [1, 2, 3], yaw: 0.1, pitch: 0.5, dist: 40 }; return p; };

describe('project files', () => {
  it('every position, setting, cable, damage and record survives a save and a load', () => { const p = rich(), q = readProject(JSON.parse(JSON.stringify(p))); expect(q).toEqual(p); expect(buildDeck(q.bench).text).toBe(buildDeck(p.bench).text); });
  it('settings added after a file was written get their default', () => { const p: any = JSON.parse(JSON.stringify(rich())); delete p.bench.scope.cursor; delete p.bench.sim; delete p.progress.hints; const q = readProject(p), d = defaultBench(); expect(q.bench.scope.cursor).toEqual(d.scope.cursor); expect(q.bench.sim).toEqual(d.sim); expect(q.bench.parts.length).toBe(p.bench.parts.length); });
  it('an impossible switch position or a setting of the wrong kind becomes the default, and the rest stays', () => {
    const p: any = JSON.parse(JSON.stringify(rich())), d = defaultBench(); p.bench.meter.range = 'r1'; p.bench.scope.ch[0].coupling = 'XX'; p.bench.scope.sdiv = 'fast'; p.bench.gen.ch = 'none'; p.bench.trainer.sw = [true]; p.bench.scope.ch[1].vdiv = null;
    const q = readProject(p); expect(q.bench.meter.range).toBe('OFF'); expect(q.bench.scope.ch[0].coupling).toBe('DC'); expect(q.bench.scope.sdiv).toBe(d.scope.sdiv); expect(q.bench.gen.ch).toEqual(d.gen.ch); expect(q.bench.trainer.sw.length).toBe(16); expect(q.bench.scope.ch[1].vdiv).toBe(1); expect(q.bench.scope.power).toBe(true);
  });
  it('every worksheet bench comes through a save unchanged', () => { for (const e of LIBRARY) e.stages.forEach((_, i) => { const p = newProject({ exp: e.id, bench: seedBench(e.stages, i) }); expect(readProject(JSON.parse(JSON.stringify(p))), `${e.id} ${i}`).toEqual(p); }); });
  it('refuses foreign files', () => { for (const x of [null, 5, {}, { v: 1, bench: {} }]) expect(() => readProject(x)).toThrow(/ไม่ใช่โปรเจกต์/); expect(() => readProject({ v: FORMAT + 1 })).toThrow(/ใหม่กว่า/); expect(() => readProject({ v: 1, lab: 'physics' })).toThrow(/แล็บอื่น/); });
  it('drops what a damaged file contains instead of crashing', () => {
    const p: any = JSON.parse(JSON.stringify(rich())), n = p.bench.parts.length, c = p.bench.cables.length; p.bench.parts.push({ id: 'x', type: 'warpcore', pins: [] }, { id: 'y', type: 'resistor', pins: ['t0.1.a', 't0.5.a'], value: '1k\n.include x' }, null, { id: 'z', type: 'resistor', pins: ['t0.1.a'] }); p.bench.cables.push({ id: 'q', kind: 'laser', ends: [] }, { id: 'w', kind: 'jumper', ends: [{ at: 4 }, { at: null }] }); p.rows.push({ label: 3 });
    const q = readProject(p); expect(q.bench.parts.length).toBe(n); expect(q.bench.cables.length).toBe(c); expect(q.rows.length).toBe(2); expect(() => buildDeck(q.bench)).not.toThrow();
  });
  it('a project is exactly as heavy as its circuit: no solver state is stored', () => expect(JSON.stringify(rich()).length).toBeLessThan(20000));
});

describe('report', () => {
  it('CSV keeps simulated and real values apart, quotes text and defuses formulas', () => { const s = toCsv(rich(), null); expect(s.charCodeAt(0)).toBe(0xfeff); expect(s).toContain('"แรงดัน, ขาออก"'); expect(s).toMatch(/จำลอง/); expect(s).toMatch(/วัดจริง/); expect(s).not.toMatch(/(^|,)=1\+1/m); });
  it('lists parts and nets of the circuit', () => { const w = wiring(rich().bench); expect(w.parts.length).toBe(rich().bench.parts.length); expect(w.nets.length).toBeGreaterThan(3); });
  it('PDF has a page object per picture and a cross-reference table that points at real objects', () => {
    const j = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), out = pdfFromJpegs([{ data: j, w: 100, h: 141 }, { data: j, w: 100, h: 141 }], 'รายงาน'), t = Buffer.from(out).toString('latin1');
    expect(t.startsWith('%PDF-1.')).toBe(true); expect(t.trimEnd().endsWith('%%EOF')).toBe(true); expect(t.match(/\/Type\s*\/Page\b/g)!.length).toBe(2);
    const at = +/startxref\s+(\d+)/.exec(t)![1]; expect(t.slice(at, at + 4)).toBe('xref'); const rows = t.slice(at).match(/^\d{10} \d{5} n/gm)!; rows.forEach((r, i) => expect(t.slice(+r.slice(0, 10)).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
  it('reads typed values with prefixes and Thai decimals', () => { const T: [string, number | null][] = [['4.95', 4.95], ['3.2m', 0.0032], ['3,16 mA', 0.00316], ['1.59k', 1590], ['1.6 kHz', 1600], ['-5 V', -5], ['100n', 1e-7], ['47 µF', 47e-6], ['2.2MΩ', 2.2e6], ['1e3', 1000], ['abc', null], ['', null]]; for (const [s, v] of T) { const r = parseValue(s); if (v === null) expect(r, s).toBeNull(); else expect(r! / v, s).toBeCloseTo(1, 9); } });
  it('cut-off frequency by interpolation', () => { const f = Array.from({ length: 121 }, (_, i) => 10 * 10 ** (i / 30)), lp = { f, mag: f.map((x) => -10 * Math.log10(1 + (x / 1591.5) ** 2)), phase: f.map(() => 0) }, hp = { ...lp, mag: f.map((x) => -10 * Math.log10(1 + (1591.5 / x) ** 2)) }; expect(cutoff(lp)! / 1591.5).toBeCloseTo(1, 2); expect(cutoff(hp)! / 1591.5).toBeCloseTo(1, 2); expect(cutoff({ ...lp, mag: f.map(() => 0) })).toBeNull(); });
});

describe('updates', () => {
  it('compares versions as numbers', () => { const T: [string, string, boolean][] = [['1.10.0', '1.9.3', true], ['1.9.3', '1.10.0', false], ['v2.0.0', '1.9', true], ['1.0.0', '1.0.0', false], ['1.0.0', '1.0.0-beta', true], ['1.0.0-beta', '1.0.0', false], ['1.0.0-beta.2', '1.0.0-beta.1', true]]; for (const [a, b, r] of T) expect(newer(a, b), `${a} > ${b}`).toBe(r); });
  const h = 'a'.repeat(64), rel = (o: object = {}, a: object = {}) => ({ tag_name: 'v1.2.0', body: 'ข้อความ', assets: [{ name: 'LABVERSE.apk', size: 5, digest: `sha256:${h}`, browser_download_url: 'https://github.com/x/y/releases/download/v1.2.0/LABVERSE.apk', ...a }], ...o });
  it('takes the APK and its hash', () => { expect(parseRelease(rel())).toMatchObject({ version: '1.2.0', sha256: h, size: 5 }); expect(parseRelease(rel({ body: `SHA-256 ${h}` }, { digest: null })).sha256).toBe(h); });
  it('never offers a file without a hash, from another host, or without an APK', () => { expect(() => parseRelease(rel({}, { digest: null }))).toThrow(/SHA-256/); expect(() => parseRelease(rel({}, { browser_download_url: 'https://github.com.evil.io/a.apk' }))).toThrow(/GitHub/); expect(() => parseRelease(rel({}, { browser_download_url: 'http://github.com/a.apk' }))).toThrow(/GitHub/); expect(() => parseRelease(rel({ assets: [] }))).toThrow(/APK/); expect(() => parseRelease(null)).toThrow(); });
});

describe('advice on the bench', () => {
  const b = () => { const x = defaultBench(); x.trainer.power = true; return x; }, keys = (x: ReturnType<typeof b>, f: any = null) => checkBench(x, f).map((i) => `${i.level}:${i.key}`);
  const cable = (kind: keyof typeof CABLE_ENDS, at: (string | null)[], o = {}) => ({ id: `c${Math.random()}`, kind, color: '#f00', ends: at.map((a) => ({ at: a })), ...o });
  it('a clean bench gives no advice', () => expect(checkBench(b(), null)).toEqual([]));
  it('finds a shorted resistor and an IC without supply', () => { const x = b(); x.parts.push({ id: 'r', type: 'resistor', pins: ['t0.5.a', 't0.5.c'], value: 1000, tol: 1 } as any, { id: 'u', type: '74LS00', pins: [1, 2, 3, 4, 5, 6, 7].map((i) => `t0.${20 + i}.e`).concat([1, 2, 3, 4, 5, 6, 7].map((i) => `t0.${28 - i}.f`)), tol: 1 } as any); const k = keys(x).join(); expect(k).toContain('warn:shr'); expect(k).toContain('warn:vccu'); });
  it('a wrong probe factor and a missing ground clip are reported', () => { const x = b(); x.scope.power = true; x.scope.ch[0].on = true; x.scope.ch[0].probe = 10; x.cables.push(cable('probe', ['s.ch1', 't0.5.a', null], { atten: 1 }) as any); const k = keys(x).join(); expect(k).toContain('warn:att'); expect(k).toContain('warn:gnd'); });
  it('a blown fuse, a damaged part and a solver failure are always bad news', () => { const x = b(); x.meter.fuse = false; x.parts.push({ id: 'r', type: 'resistor', pins: ['t0.5.a', 't0.9.a'], value: 100, tol: 1, damaged: 'ไหม้' } as any); const k = keys(x, { error: 'singular matrix', stats: {}, hot: {}, clash: [], floating: [] }); expect(k).toEqual(expect.arrayContaining(['bad:fuse', 'bad:dmgr', 'bad:error'])); });
});
