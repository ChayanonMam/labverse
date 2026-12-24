// Development only: drives the lab through the same pointer events a user produces.
import type { World } from '../scene/world';
import type { SimClient } from '../engine/client';
import { useLab } from '../state/store';
import { PARTS } from '../core/parts';
import { PITCH, holeOf } from '../core/board';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export function makeDrive(world: World, sim: SimClient) {
  const el = world.el, fire = (t: string, x: number, y: number, o: PointerEventInit = {}) => el.dispatchEvent(new PointerEvent(t, { pointerId: 77, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, ...o }));
  const at = (id: string) => { const p = world.project(id); if (!p) throw new Error('no such point: ' + id); return p; };
  const d = {
    wait,
    /** move the camera at once and draw: a hidden browser pane hardly runs animation frames */
    look(mode: 'bench' | 'first' | 'top' | 'focus', f: string | null = null) { useLab.getState().look(mode, f); world.settle(); },
    /** camera on one point */
    near(id: string, dist: number, pitch = 0.9, yaw = 0) { const p = world.pose(id)!.pos; world.rig.goal.t.copy(p); Object.assign(world.rig.goal, { dist, pitch, yaw }); world.settle(); },
    draw(n = 1) { world.settle(n); },
    /** press and release on a control or terminal */
    async tap(id: string) { const p = at(id); fire('pointermove', p.x, p.y, { buttons: 0 }); fire('pointerdown', p.x, p.y); await wait(20); fire('pointerup', p.x, p.y); await wait(40); },
    async turn(id: string, px: number) { const p = at(id); fire('pointerdown', p.x, p.y); for (let i = 1; i <= 10; i++) fire('pointermove', p.x, p.y - (px * i) / 10); fire('pointerup', p.x, p.y - px); await wait(40); },
    async drag(a: string, b: string) { const p = at(a), q = at(b); fire('pointerdown', p.x, p.y); for (let i = 1; i <= 8; i++) { fire('pointermove', p.x + ((q.x - p.x) * i) / 8, p.y + ((q.y - p.y) * i) / 8); await wait(8); } fire('pointerup', q.x, q.y); await wait(40); },
    async part(type: string, pins: string[], o: object = {}) { useLab.getState().takePart(type, o); const id = useLab.getState().hold!.id; for (const p of pins) await d.tap(p); return id; },
    /** put a rigid package down by pointing at its middle, with pin 1 in the given hole */
    async chip(type: string, pin1: string, o: object = {}, rot = 0) {
      const f = PARTS.get(type)!.foot, T = (p: [number, number]) => (rot === 1 ? [-p[1], p[0]] : rot === 2 ? [-p[0], -p[1]] : rot === 3 ? [p[1], -p[0]] : p), g = f.map(T), h = holeOf(pin1)!, rows = g.map((q) => q[0] - g[0][0]), cols = g.map((q) => q[1] - g[0][1]), avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
      useLab.getState().takePart(type, o); const id = useLab.getState().hold!.id; for (let i = 0; i < rot; i++) world.rotateHeld();
      const p = world.projectBoard(h.x + avg(cols) * PITCH, h.z + avg(rows) * PITCH); fire('pointermove', p.x, p.y, { buttons: 0 }); fire('pointerdown', p.x, p.y); await wait(15); fire('pointerup', p.x, p.y); await wait(30);
      if (useLab.getState().hold) { const t = document.querySelector('.toasts')?.textContent ?? ''; useLab.getState().cancel(); throw new Error(`${type} at ${pin1}: ${t}`); } return id;
    },
    async wire(a: string, b: string, color = '#c02a2a', kind: 'jumper' | 'banana' | 'probe' | 'bnc' = 'jumper') { useLab.getState().takeCable(kind, color); const id = useLab.getState().hold!.id; await d.tap(a); if (!useLab.getState().hold) world.take(id, 1); await d.tap(b); return id; },
    async settle(ms = 700) { await wait(ms); return sim.frame; },
  };
  return d;
}
