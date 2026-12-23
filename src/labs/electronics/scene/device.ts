// Contract every bench instrument implements. An instrument is split the way the real one is:
// visual model, mechanical controls, terminals, display. Its electrical model lives in core/netlist.ts
// and its limits and accuracy in core/profiles.ts.
import * as THREE from 'three';
import type { Bench, DeviceId, PointId } from '../core/types';
import type { Frame } from '../engine/protocol';

export interface Control {
  id: string;
  /** what the control is called on the panel */
  name: string;
  /** legend printed on a key */
  cap?: string;
  kind: 'knob' | 'button' | 'hold' | 'toggle' | 'rocker';
  object: THREE.Object3D;
  /** text shown while the pointer is on it */
  value?: (b: Bench) => string;
  /** knob: detents turned, clockwise positive */
  turn?: (b: Bench, detents: number, fine: boolean) => void;
  press?: (b: Bench) => void;
  release?: (b: Bench) => void;
  /** screen pixels of drag per detent */
  pitch?: number;
  /** false when the change should not create an undo step */
  undo?: boolean;
}
export interface Pose { pos: THREE.Vector3; dir: THREE.Vector3 }
export interface View { target: THREE.Vector3; dist: number; yaw: number; pitch: number }

export interface Device {
  id: DeviceId;
  name: string;
  root: THREE.Group;
  controls: Control[];
  /** half extents on the bench, for collision */
  half: [number, number];
  /** connector seat in the device's own space */
  terminal(id: PointId): Pose | null;
  /** nearest terminal or hole to a hit point in world space */
  snap?(world: THREE.Vector3, max: number): PointId | null;
  /** use the simpler shapes: the details are smaller than a pixel from there */
  far?(on: boolean): void;
  /** mechanical state -> pose of knobs, levers and keys */
  sync(b: Bench): void;
  /** electrical results -> lamps, needle, screen. Returns true while something moves. */
  render(f: Frame | null, b: Bench, dt: number): boolean;
  view: View;
  /** canvas behind the display, when there is one */
  screen?: HTMLCanvasElement;
  /** what the display or the dial shows now, for a control panel beside the bench; width and height of the picture */
  mirror?: { w: number; h: number; draw(g: CanvasRenderingContext2D): void };
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** move to the neighbouring entry of a sorted list */
export function stepIn(list: number[], v: number, n: number) {
  let i = 0;
  for (let k = 1; k < list.length; k++) if (Math.abs(Math.log(list[k] / v)) < Math.abs(Math.log(list[i] / v))) i = k;
  return list[clamp(i + n, 0, list.length - 1)];
}
export function tag(o: THREE.Object3D, c: Control) { o.traverse((x) => { x.userData.ctl = c; }); return c; }
