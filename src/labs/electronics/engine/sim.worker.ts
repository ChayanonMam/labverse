/// <reference lib="webworker" />
import createEngine from './wasm/labspice.mjs';
import wasmUrl from './wasm/labspice.wasm?url';
import { SimCore } from './simcore';
import { Runner } from './runner';
import { bode, evaluate } from './bench-eval';
import type { Req, Res } from './protocol';

const post = (m: Res, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr);
const make = () => SimCore.create(createEngine as any, { locateFile: () => wasmUrl });
let run: Runner | null = null, aux: SimCore | null = null, queue: Req[] = [];
let last = 0, lastFrame = 0, lastAudio = 0, sounding = false, moved = 0, spent = 0;

async function handle(m: Req) {
  const r = run!;
  try {
    switch (m.t) {
      case 'bench': r.apply(m.bench); break;
      case 'arm': r.acq.reset(); break;
      case 'force': r.acq.force = true; break;
      case 'forget': r.sim.forgetState(); (r.sim as any).deck = null; if (r.bench) r.apply(r.bench); break;
      case 'pause': r.running = !m.on; break;
      case 'autoscale': post({ t: 'reply', id: m.id, ok: true, value: r.survey() }); break;
      case 'eval': aux ??= await make(); post({ t: 'reply', id: m.id, ok: true, value: evaluate(aux, m.bench, m.steps, m.pairs) }); break;
      case 'ac': aux ??= await make(); post({ t: 'reply', id: m.id, ok: true, value: bode(aux, m.bench, m.out, m.ref, m.f0, m.f1) }); break;
    }
  } catch (e) {
    if ('id' in m) post({ t: 'reply', id: m.id, ok: false, message: (e as Error).message }); else post({ t: 'fatal', message: String((e as Error).message ?? e) });
  }
}

function tick() {
  const now = performance.now(), r = run!;
  const wall = Math.min(0.06, (now - last) / 1000);
  last = now;
  if (r.bench && r.running && !r.sim.error) {
    const got = r.advance(wall * r.bench.sim.speed, 12);
    moved += got; spent += wall;
    if (spent > 0.25) { r.ratio += (moved / spent - r.ratio) * 0.5; moved = spent = 0; }
  }
  if (r.bench && now - lastFrame > 32) {
    lastFrame = now;
    const f = r.frame(), tr: Transferable[] = [];
    for (const set of [f.scope?.tr, f.scope?.zoom, [f.scope?.math]]) for (const t of set ?? []) if (t) tr.push(t.lo.buffer, t.hi.buffer);
    post(f, tr);
    if (f.scope?.done) r.bench.scope.run = 'stop';
  }
  if (r.bench && now - lastAudio > 160) {
    lastAudio = now;
    const pcm = r.audio();
    if (pcm || sounding) post({ t: 'audio', pcm, rate: 44100 }, pcm ? [pcm.buffer] : []);
    sounding = !!pcm;
  }
  setTimeout(tick, Math.max(0, 16 - (performance.now() - now)));
}

self.onmessage = (e: MessageEvent<Req>) => { if (run) void handle(e.data); else queue.push(e.data); };
const t0 = performance.now();
make().then((s) => {
  run = new Runner(s, post);
  post({ t: 'ready', ms: performance.now() - t0 });
  for (const m of queue) void handle(m);
  queue = [];
  last = performance.now();
  tick();
}, (e) => post({ t: 'fatal', message: String(e?.message ?? e) }));
