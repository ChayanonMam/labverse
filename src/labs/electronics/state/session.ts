// Connects the bench state to the simulator, and simulator events back to the bench.
import { SimClient } from '../engine/client';
import { autoSetup, measKeys } from '../engine/scope';
import { PARTS } from '../core/parts';
import type { World } from '../scene/world';
import { MNAME, MUNIT } from '../scene/scopescreen';
import { newId } from '../core/types';
import { deleteBlob, onWork, putBlob, saveProject } from '@sdk';
import { create } from 'zustand';
import { fx } from './fx';
import { ops } from './ops';
import { assistOf } from './project';
import { useLab } from './store';

/** what the top bar says about saving */
export const useSaved = create<{ state: 'saved' | 'waiting' | 'failed'; at: number }>()(() => ({ state: 'saved', at: 0 }));
const why = (e: Error) => (e.name === 'QuotaExceededError' ? 'พื้นที่เก็บข้อมูลของเบราว์เซอร์เต็ม ลบโปรเจกต์หรือไฟล์แล็บที่ไม่ใช้ หรือส่งออกโปรเจกต์นี้ไว้ก่อน' : e.message);

export class Session {
  readonly sim = new SimClient();
  world: World | null = null;
  /** set when the engine itself cannot run */
  fatal: string | null = null;
  private off: (() => void)[] = []; private timer = 0; private saver = 0; private saved = 0; private asked = 0; private saving: Promise<void> = Promise.resolve();
  constructor(onFatal: (m: string) => void) {
    const lab = useLab.getState; this.push(); useSaved.setState({ state: 'saved', at: lab().project.updated });
    this.off.push(onWork({ dirty: () => lab().dirty !== this.saved, save: () => this.save(), name: () => lab().project.name }));
    this.off.push(useLab.subscribe((s, p) => {
      if (s.project.id !== p.project.id) { this.sim.send({ t: 'forget' }); fx.silence(); }
      if (s.project.bench !== p.project.bench && !this.timer) this.timer = window.setTimeout(() => this.push(), 12);
      if (s.dirty !== p.dirty && s.dirty) { if (useSaved.getState().state === 'saved') useSaved.setState({ state: 'waiting' }); if (!this.saver) this.saver = window.setTimeout(() => void this.save().catch(() => {}), 900); }
      if ((s.settings.sound !== p.settings.sound && !s.settings.sound) || (!s.project.bench.sim.running && p.project.bench.sim.running)) fx.silence();
    }));
    this.off.push(this.sim.on((m) => {
      const b = lab().project.bench;
      switch (m.t) {
        case 'fatal': this.fatal = m.message; onFatal(m.message); break;
        case 'restart': fx.silence(); lab().toast({ kind: 'warn', text: 'ตัวจำลองหยุด กำลังเริ่มใหม่ให้', sub: 'วงจรยังอยู่ครบ ค่าทั้งหมดจะคำนวณใหม่ตั้งแต่ต้น' }); break;
        case 'damage': { const p = b.parts.find((x) => x.id === m.part); if (!p || p.damaged) break; lab().edit((n) => { n.parts.find((x) => x.id === m.part)!.damaged = m.why; }, null); lab().toast({ kind: 'bad', text: `${PARTS.get(p.type)!.th} เสียหาย`, sub: m.why }); fx.play('fail'); fx.buzz(60); break; }
        case 'fuse': if (b.meter.fuse) { lab().edit((n) => { n.meter.fuse = false; }, null); lab().toast({ kind: 'bad', text: 'ฟิวส์มิเตอร์ขาด', sub: 'กระแสเกิน 0.5 A' }); fx.play('fail'); fx.buzz(60); } break;
        case 'audio': fx.speaker(b.sim.running ? m.pcm : null, m.rate); break;
        case 'frame': {
          if (m.scope?.done && b.scope.run === 'single') lab().edit((n) => { n.scope.run = 'stop'; }, null);
          let v = 0; if (b.sim.running && !m.error) for (const p of b.parts) if (p.type === 'buzzer' && !p.damaged) { const s = m.stats?.[p.id]; if (s && s.mean > 1.8) v = Math.max(v, Math.min(1, (s.mean - 1.5) / 3.5)); } fx.buzzerOn(v);
        }
      }
    }));
    const mine = { force: () => this.sim.send({ t: 'force' }), arm: () => { this.push(); this.sim.send({ t: 'arm' }); }, autoscale: () => void this.autoscale(), shot: () => void this.shot('scope'), record: () => this.recordScope() };
    Object.assign(ops, mine);
    // the next lab may already be open when this one finishes closing: take back only our own keys
    this.off.push(() => { for (const k of Object.keys(mine) as (keyof typeof mine)[]) if (ops[k] === mine[k]) ops[k] = () => {}; });
    const hide = () => { if (document.hidden) { fx.silence(); void this.save(true).catch(() => {}); } }; document.addEventListener('visibilitychange', hide); this.off.push(() => document.removeEventListener('visibilitychange', hide));
  }
  /** send the present bench to the simulator now */
  push() { clearTimeout(this.timer); this.timer = 0; this.sim.send({ t: 'bench', bench: useLab.getState().project.bench }); }

  /** how the cables lie cannot be told yet: one is in the hand or still moving, or there is no scene */
  private get restless() { return !!useLab.getState().hold || !this.world?.hands.calm; }
  /** an edit is written within a second, but a cable takes up to four to come to rest: write once more when they lie still */
  private later() { clearTimeout(this.calmer); if (!this.gone) this.calmer = window.setTimeout(() => { if (this.restless) this.later(); else void this.save().catch(() => {}); }, 700); }
  private calmer = 0; private owed = false; private gone = false;

  /** write the project if it changed; rejects, and says so on screen, when the device refuses. `leaving`: there is no time to wait for the cables */
  save(leaving = false): Promise<void> {
    clearTimeout(this.saver); this.saver = 0; const s = useLab.getState(), at = s.dirty; if (at === this.asked && (!this.owed || this.gone)) return this.saving; this.asked = at;
    if (leaving && !s.hold) this.world?.hands.rest(); this.owed = this.restless; if (this.owed) this.later();
    // a wire in the hand is not part of the circuit yet: store the bench as it was before
    // how the cables lie is known only to the 3D scene
    const ropes = s.hold || !this.world ? s.project.ropes : this.world.hands.shapes(), base = { ...s.project, ropes };
    const p = s.hold && s.before ? { ...base, bench: { ...s.before, trainer: s.project.bench.trainer, scope: s.project.bench.scope, gen: s.project.bench.gen, meter: s.project.bench.meter } } : base;
    const run = this.saving.catch(() => {}).then(() => saveProject(p)).then(() => { this.saved = at; if (useLab.getState().dirty === at) useSaved.setState({ state: 'saved', at: Date.now() }); }, (e: Error) => { this.asked = -1; useSaved.setState({ state: 'failed' }); useLab.getState().toast({ kind: 'bad', text: 'บันทึกโปรเจกต์ไม่สำเร็จ', sub: why(e) }); throw e; });
    this.saving = run; run.catch(() => {}); return run;
  }
  private async autoscale() {
    const { toast, edit, project } = useLab.getState(); if (assistOf(project) === 'exam') { toast({ kind: 'info', text: 'โหมดสอบปิด Auto Scale', sub: 'ตั้ง Volts/Div, Time/Div และทริกเกอร์เอง' }); return; } this.push();
    try { const r = await this.sim.survey(), n = autoSetup(project.bench.scope, r); if (n) { edit((b) => { b.scope = { ...n, menu: b.scope.menu, hide: b.scope.hide, meas: b.scope.meas, cursor: b.scope.cursor }; }); } else toast({ kind: 'warn', text: 'Auto Scale ไม่พบสัญญาณ', sub: 'ตรวจว่าโพรบเสียบที่ CH และแตะจุดวัดอยู่' }); } catch (e) { toast({ kind: 'bad', text: 'Auto Scale ไม่สำเร็จ', sub: (e as Error).message }); }
  }
  /** keep a picture in the notebook */
  async shot(kind: 'scope' | 'bench') {
    const s = useLab.getState(), w = this.world; if (!w) return;
    try {
      const data = kind === 'scope' ? await w.scopeImage() : await w.capture(), id = newId('S'), n = s.project.shots.filter((x) => x.kind === kind).length + 1, name = `${kind === 'scope' ? 'จอสโคป' : 'โต๊ะทดลอง'} ${n}`;
      await putBlob({ id, project: s.project.id, name, type: data.type, t: Date.now(), data }); s.patch((p) => { p.shots = [...p.shots, { id, kind, t: Date.now(), name }]; });
      s.toast({ kind: 'good', text: `เก็บภาพ ${name} ลงสมุดแล้ว` }); fx.play('button');
    } catch (e) { s.toast({ kind: 'bad', text: 'เก็บภาพไม่สำเร็จ', sub: (e as Error).message }); }
  }
  async dropShot(id: string) { await deleteBlob(id); useLab.getState().patch((p) => { p.shots = p.shots.filter((x) => x.id !== id); }); }
  /** copy the measurements shown on the oscilloscope into the table */
  recordScope() {
    const s = useLab.getState(), f = this.sim.frame?.scope, sc = s.project.bench.scope; if (!f) return;
    const list = sc.meas.length ? sc.meas : ['freq', 'vpp', 'mean', 'rms'].map((k) => `${k}:${sc.sel}`); let n = 0;
    for (const id of list) { const [k, c] = id.split(':'), v = f.meas[+c]?.[k as (typeof measKeys)[number]]; if (v === undefined || !Number.isFinite(v)) continue; s.addRow({ label: `CH${+c + 1} ${MNAME[k]}`, unit: MUNIT[k], source: 'sim', value: +v.toPrecision(5) }); n++; }
    s.toast(n ? { kind: 'good', text: `บันทึกค่าจากสโคป ${n} รายการ` } : { kind: 'warn', text: 'ยังไม่มีค่าที่วัดได้บนสโคป' });
  }
  dispose() { this.gone = true; clearTimeout(this.calmer); void this.save().catch(() => {}); clearTimeout(this.timer); for (const f of this.off) f(); fx.silence(); this.sim.dispose(); }
}
