// Watches the bench while an experiment is open and decides which steps are done. Wiring checks run after every
// change; checks that need a scripted simulation run once the bench has been still for a moment.
import { create } from 'zustand';
import type { Bench } from '../core/types';
import type { Experiment } from '../exp/format';
import { type Evaluate, Judge, type Verdict, gradeExam, isLive } from '../exp/grade';
import { makeFault, working } from '../exp/fault';
import type { Session } from './session';
import { fx } from './fx';
import { useLab } from './store';

export const useGuide = create<{ step: number; res: (Verdict | null)[]; busy: boolean; job: string | null }>()(() => ({ step: -1, res: [], busy: false, job: null }));
/** first step not finished yet; equals the number of steps when all are */
export const currentStep = (e: Experiment, passed: string[]) => { const i = e.steps.findIndex((_, k) => !passed.includes(`s${k}`)); return i < 0 ? e.steps.length : i; };

export class Guide {
  private t1 = 0; private t2 = 0; private seq = 0; private off: () => void; private run: Evaluate;
  constructor(readonly e: Experiment, ses: Session) {
    this.run = (b, s, p) => ses.sim.evaluate(b, s, p);
    this.off = useLab.subscribe((s, p) => { if (s.project.bench !== p.project.bench || s.project.rows !== p.project.rows || s.project.progress !== p.project.progress || s.hold !== p.hold) this.kick(); }); this.kick();
  }
  private kick() { clearTimeout(this.t1); this.t1 = window.setTimeout(() => this.live(), 120); }
  private live() {
    const { project: p, hold } = useLab.getState(); if (hold || p.mode !== 'guided') return; const i = currentStep(this.e, p.progress.passed), seq = ++this.seq; clearTimeout(this.t2);
    if (i >= this.e.steps.length) { useGuide.setState({ step: i, res: [], busy: false }); return; }
    const need = this.e.steps[i].need, j = new Judge(this.e, p.bench, p.rows), res = need.map((c) => (isLive(c) ? j.live(c) : null)); useGuide.setState({ step: i, res, busy: false });
    if (!need.length || res.some((r) => r && !r.ok)) return; if (res.every(Boolean)) { this.pass(i); return; }
    this.t2 = window.setTimeout(async () => {
      useGuide.setState({ busy: true }); const out = [...res]; for (let k = 0; k < need.length; k++) { if (out[k]) continue; out[k] = await j.check(need[k], this.run); if (seq !== this.seq) return; }
      useGuide.setState({ res: out, busy: false }); if (out.every((r) => r!.ok)) this.pass(i);
    }, 650);
  }
  pass(i: number) {
    const s = useLab.getState(), k = `s${i}`; if (s.project.progress.passed.includes(k)) return; fx.play('switch'); fx.buzz(18);
    s.patch((p) => { const passed = [...p.progress.passed, k]; p.progress = { ...p.progress, passed, step: i + 1, finished: passed.length >= this.e.steps.length ? Date.now() : p.progress.finished }; });
    if (i + 1 >= this.e.steps.length) s.toast({ kind: 'good', text: 'ครบทุกขั้นตอนแล้ว', sub: 'ส่งออกรายงานได้จากสมุดบันทึก' });
  }
  /** exam: grade what is on the bench now */
  async submit() {
    const s = useLab.getState(); useGuide.setState({ job: 'กำลังตรวจวงจรและค่าที่บันทึก' });
    try { const g = await gradeExam(this.e, s.project.bench, s.project.rows, this.run); s.patch((p) => { p.progress = { ...p.progress, grade: g, attempts: p.progress.attempts + 1, finished: Date.now() }; }); } catch (x) { s.toast({ kind: 'bad', text: 'ตรวจไม่สำเร็จ จึงยังไม่ให้คะแนน', sub: (x as Error).message }); } finally { useGuide.setState({ job: null }); }
  }
  /** troubleshooting: put a circuit with one hidden fault on the bench */
  async plant() {
    const s = useLab.getState(); useGuide.setState({ job: 'กำลังเตรียมวงจรที่มีจุดเสีย' });
    try { const f = await makeFault(this.e, this.run); if (!f) throw new Error('การทดลองนี้ยังสร้างจุดเสียไม่ได้'); s.edit((b) => { const place = b.place; Object.assign(b, f.bench, { place }); }, null); s.patch((p) => { p.progress = { ...p.progress, fault: f.answer }; }); useLab.setState({ past: [], future: [] }); } catch (x) { s.toast({ kind: 'bad', text: 'เตรียมวงจรไม่สำเร็จ', sub: (x as Error).message }); } finally { useGuide.setState({ job: null }); }
  }
  async tryFix() {
    const s = useLab.getState(); useGuide.setState({ job: 'กำลังทดสอบวงจร' });
    try { const ok = await working(this.e, s.project.bench, this.run); s.patch((p) => { p.progress = { ...p.progress, attempts: p.progress.attempts + 1, finished: ok ? Date.now() : null }; }); if (ok) { fx.play('switch'); } else s.toast({ kind: 'warn', text: 'วงจรยังทำงานไม่ถูกต้อง', sub: 'วัดไล่ทีละจุดจากแหล่งจ่ายไปหาเอาต์พุต' }); } finally { useGuide.setState({ job: null }); }
  }
  /** wiring and behaviour of the whole circuit, for the checklist */
  async review(b: Bench): Promise<Verdict[]> { const j = new Judge(this.e, b), out: Verdict[] = []; for (const v of this.e.verify) out.push(await j.check(v.check, this.run)); return out; }
  dispose() { clearTimeout(this.t1); clearTimeout(this.t2); this.seq++; this.off(); }
}
