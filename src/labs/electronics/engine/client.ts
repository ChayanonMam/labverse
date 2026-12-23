// Main-thread side of the simulation worker. A worker that dies is replaced; the circuit is sent again and solved from
// the start, and until then there is no frame, so no instrument shows a value nobody calculated.
import type { Bench, PointId } from '../core/types';
import type { Stat } from '../core/parts';
import type { AcResult, EvalStep, Frame, Req, Res } from './protocol';

type Listener = (m: Res) => void;
/** a worker that says nothing for this long is stuck; the longest scripted run is limited to 12 s */
const SILENT = 30000;
export class SimClient {
  private w!: Worker;
  private next = 1;
  private wait = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private subs = new Set<Listener>();
  private bench: Req | null = null; private crashes: number[] = []; private gone = false; private retry = 0; private heard = performance.now(); private dog = 0;
  /** newest frame; read by the render loop without going through React */
  frame: Frame | null = null;
  ready = false;
  constructor(private tries = 3) { this.start(); this.dog = window.setInterval(() => this.watch(), 5000); }
  private start() {
    this.heard = performance.now(); const w = (this.w = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }));
    w.onmessage = (e: MessageEvent<Res>) => {
      const m = e.data; this.heard = performance.now(); if (w !== this.w) return;
      if (m.t === 'fatal') { this.crash(m.message); return; }
      if (m.t === 'frame') this.frame = m;
      if (m.t === 'ready') this.ready = true;
      if (m.t === 'reply') { const p = this.wait.get(m.id); this.wait.delete(m.id); if (m.ok) p?.ok(m.value); else p?.no(new Error(m.message)); return; }
      this.tell(m);
    };
    w.onerror = (e) => { e.preventDefault?.(); if (w === this.w) this.crash(e.message || 'ตัวจำลองหยุดทำงาน'); };
  }
  private tell(m: Res) { for (const f of [...this.subs]) f(m); }
  private last = 0;
  private watch() {
    // a computer waking from sleep, or a page that was itself held up, says nothing about the worker
    const now = performance.now(), held = now - this.last > 9000; this.last = now; if (held) { this.heard = Math.max(this.heard, now - SILENT / 2); return; }
    if (!document.hidden && (this.bench || this.wait.size) && now - this.heard > SILENT) this.crash('ตัวจำลองไม่ตอบสนอง');
  }
  /** drop a dead worker; everyone waiting for an answer is told there will be none */
  private crash(why: string) {
    if (this.gone || this.retry) return; this.w.onmessage = this.w.onerror = null; this.w.terminate(); this.frame = null; this.ready = false;
    for (const p of this.wait.values()) p.no(new Error('ตัวจำลองหยุดก่อนได้คำตอบ')); this.wait.clear();
    const now = performance.now(); this.crashes = [...this.crashes.filter((t) => now - t < 60000), now];
    if (this.crashes.length > this.tries) { this.tell({ t: 'fatal', message: why }); return; }
    this.tell({ t: 'restart', why }); this.retry = window.setTimeout(() => { this.retry = 0; if (this.gone) return; this.start(); if (this.bench) this.w.postMessage(this.bench); for (const [id, m] of this.held) if (this.wait.has(id)) this.w.postMessage(m); this.held.clear(); }, 250 * this.crashes.length);
  }
  /** questions asked while a new worker is starting */
  private held = new Map<number, object>();
  /** start again by hand after the automatic attempts were used up */
  revive() { this.crashes = []; if (this.gone || this.retry || this.ready) return; this.start(); if (this.bench) this.w.postMessage(this.bench); }
  /** development and tests: end the worker the way a crash does */
  kill() { this.crash('ทดสอบการหยุดของตัวจำลอง'); }
  on(f: Listener) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  send(m: Req) { if (m.t === 'bench') this.bench = m; if (!this.retry) this.w.postMessage(m); }
  private ask<T>(m: object): Promise<T> {
    const id = this.next++; if (this.gone) return Promise.reject(new Error('ปิดห้องแล็บแล้ว'));
    return new Promise((ok, no) => { this.wait.set(id, { ok, no }); if (this.retry) this.held.set(id, { ...m, id }); else this.w.postMessage({ ...m, id }); });
  }
  survey() { return this.ask<({ min: number; max: number; freq: number } | null)[]>({ t: 'autoscale' }); }
  evaluate(bench: Bench, steps: EvalStep[], pairs: [PointId, PointId][]) { return this.ask<(Stat | null)[][]>({ t: 'eval', bench, steps, pairs }); }
  ac(bench: Bench, out: PointId, ref: PointId, f0: number, f1: number) { return this.ask<AcResult>({ t: 'ac', bench, out, ref, f0, f1 }); }
  dispose() { this.gone = true; clearInterval(this.dog); clearTimeout(this.retry); this.w.terminate(); for (const p of this.wait.values()) p.no(new Error('ปิดห้องแล็บแล้ว')); this.wait.clear(); this.subs.clear(); }
}
