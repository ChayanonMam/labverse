// Taking something out of a drawer by dragging it onto the bench. A mouse drags after a few pixels. A finger must first
// say that it is not scrolling: by moving sideways, or by resting on the item for a moment.
import type { PointerEvent as RP } from 'react';
import type { World } from '../scene/world';
import { small, useHud } from '../state/hud';

let bench: World | null = null;
/** the bench that things are dragged to */
export const setBench = (w: World | null) => { bench = w; };
/** set when a drag has begun, so the click that may follow does not take a second one */
let dragged = 0;
export const wasDragged = () => performance.now() - dragged < 400;

export const dragOut = (take: () => void) => ({ onPointerDown(e: RP<HTMLElement>) {
  if (e.button || !bench) return; const el = e.currentTarget, id = e.pointerId, x0 = e.clientX, y0 = e.clientY, touch = e.pointerType !== 'mouse'; let on = false, timer = 0, last = e.nativeEvent;
  const off = () => { clearTimeout(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off); if (!on) el.removeEventListener('touchmove', hold); };
  const start = (ev: PointerEvent) => { on = true; off(); dragged = performance.now(); try { el.releasePointerCapture(id); } catch { /* not captured */ } take(); useHud.setState({ dragging: true, ...(small() ? { panel: null } : {}) }); bench!.carry(ev); setTimeout(() => el.removeEventListener('touchmove', hold), 10000); };
  const move = (ev: PointerEvent) => { if (ev.pointerId !== id) return; last = ev; const dx = Math.abs(ev.clientX - x0), dy = Math.abs(ev.clientY - y0); if (!touch) { if (dx + dy > 7) start(ev); } else if (dx > 12 && dx > dy * 1.4) start(ev); else if (dy > 10) off(); };
  /** once it is a drag the page must not scroll under it */
  const hold = (t: TouchEvent) => { if (on && t.cancelable) t.preventDefault(); };
  if (touch) { timer = window.setTimeout(() => start(last), 320); el.addEventListener('touchmove', hold, { passive: false }); }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', off); window.addEventListener('pointercancel', off);
} });
