import { create } from 'zustand';
/** short text beside the pointer; updated by the 3D scene */
export interface Hud { x: number; y: number; title: string; value: string; tone: 'plain' | 'ok' | 'bad' }
export type Panel = 'parts' | 'wires' | 'cupboard' | 'doc' | 'book' | 'exp' | 'check' | 'set';
export interface Choose { x: number; y: number; list: { cable: string; end: number; x: number; y: number }[]; then: 'take' | 'inspect' }
export interface Float { id: string; x: number; y: number }
interface S {
  hud: Hud | null; fps: number; scale: number; /** drawer at the left, or at the bottom of a phone */ panel: Panel | null; /** reading matter at the right of a wide screen */ side: 'exp' | 'doc' | null; hidden: boolean;
  /** control panels floating over the bench, the one on top last */ floats: Float[]; /** something is being dragged out of a drawer */ dragging: boolean; /** where the magnified view is drawn, and the spot it shows */ loupe: { x: number; y: number; s: number; tx: number; ty: number } | null;
  /** connectors that lie on top of each other where the user pointed */ choose: Choose | null;
  /** a tapped hole too small to be sure of: shown first, moved by arrows, then confirmed */ fine: boolean;
}
export const useHud = create<S>()(() => ({ hud: null, fps: 0, scale: 1, panel: null, side: null, hidden: false, floats: [], dragging: false, loupe: null, choose: null, fine: false }));
/** room for a page beside the bench */
export const wide = () => innerWidth >= 1180 && innerHeight > 520;
export const small = () => innerWidth <= 760;
/** open a panel where it belongs on this screen */
export function show(k: Panel | null) { if ((k === 'exp' || k === 'doc') && wide()) useHud.setState((s) => ({ side: k, panel: s.panel === 'exp' || s.panel === 'doc' ? null : s.panel })); else useHud.setState({ panel: k }); }
export function toggle(k: Panel) { const s = useHud.getState(); if (s.panel === k) useHud.setState({ panel: null }); else if (s.side === k) useHud.setState({ side: null }); else show(k); }
