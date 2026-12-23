// Serializable state of a laboratory bench. Everything the user can move, plug, turn or press is here;
// 3D objects, the netlist and the simulation are all derived from it.

export type PointId = string; // breadboard hole, trainer socket, or instrument jack

export type Connector = 'pin' | 'clip' | 'banana' | 'bnc';

export type CableKind = 'jumper' | 'probe' | 'bncclip' | 'testlead' | 'banana' | 'bnc';

export interface CableEnd { at: PointId | null; /** resting place on the desk when unplugged, cm */ rest?: [number, number, number] }

export interface Cable {
  id: string;
  kind: CableKind;
  color: string;
  /** jumper/banana/bnc/testlead: 2 ends. probe & bncclip: BNC, signal tip, ground clip. */
  ends: CableEnd[];
  /** oscilloscope probe slider */
  atten?: 1 | 10;
  /** troubleshooting fault: conductor broken inside the insulation */
  broken?: boolean;
}

export interface Part {
  id: string;
  type: string;
  /** main value in SI units (ohm, farad, henry) or a variant key such as LED colour */
  value?: number;
  variant?: string;
  /** actual/nominal ratio of this individual part, used in Realistic mode */
  tol?: number;
  pins: (PointId | null)[];
  /** resting place on the desk when not inserted, cm */
  rest?: [number, number, number];
  /** switch position, button pressed, potentiometer wiper 0..1 */
  state?: number;
  damaged?: string | null;
  /** troubleshooting fault, never shown: open inside, or value off by this factor. A replacement part has none. */
  fault?: 'open' | number;
}

export interface TrainerState {
  power: boolean;
  vpos: number; vneg: number;          // knob positions in volts, 0..15
  vr1: number; vr2: number;            // wiper 0..1 (1k, 100k)
  fgFreq: number; fgWave: 'sine' | 'triangle' | 'square'; fgAmp: number; // Hz, Vpp
  cntExt: boolean; cntMode: 'freq' | 'th' | 'tl';
  sw: boolean[];                       // SW0..SW15
  pulse: [boolean, boolean];           // A, B pressed
}

export type Coupling = 'DC' | 'AC' | 'GND';
export interface ScopeChannel { on: boolean; vdiv: number; pos: number; coupling: Coupling; probe: 1 | 10 | 100; bw20: boolean; invert: boolean; /** V/div knob in fine steps */ fine?: boolean }
export interface ScopeState {
  power: boolean;
  ch: ScopeChannel[];
  sdiv: number; hpos: number;          // s/div, trigger position in seconds from centre
  trig: { src: number; level: number; slope: 'rise' | 'fall'; mode: 'auto' | 'normal' };
  run: 'run' | 'stop' | 'single';
  menu: string; sel: number;           // open menu and selected channel
  page: number; hide: boolean; mq: number; // menu page, menu hidden, measurement type being chosen
  zoom: number;                        // 1 = off, else magnification of the dual window
  meas: string[];                      // e.g. "freq:0"
  cursor: { mode: 'off' | 'time' | 'volt'; a: number; b: number; src: number; active: 0 | 1 }; // divisions from centre
  acq: 'normal' | 'average';
  math: { on: boolean; op: '+' | '-' | '×'; a: number; b: number; vdiv: number; pos: number };
}

export type GenWave = 'sine' | 'square' | 'ramp' | 'pulse' | 'noise';
export interface GenChannel {
  on: boolean; wave: GenWave; freq: number; amp: number; /** Vpp into the configured load */
  offset: number; phase: number; duty: number; symmetry: number; load: 'HighZ' | '50';
}
export interface GenState {
  power: boolean; model: string; ch: [GenChannel, GenChannel]; sel: 0 | 1;
  menu: 'wave' | 'setting' | 'utility'; field: string; digit: number; entry: string; msg: string;
}

export interface MeterState { range: string; /** ohm-zero knob, 1 = nominal */ zero: number; fuse: boolean }

export interface SimSettings {
  realistic: boolean;
  /** requested laboratory seconds per wall-clock second */
  speed: number;
  running: boolean;
}

export type DeviceId = 'trainer' | 'scope' | 'gen' | 'meter';
/** position on the bench top, cm, and turn about the vertical axis in degrees */
export interface Place { x: number; z: number; ry: number }

export interface Bench {
  place: Record<DeviceId, Place>;
  parts: Part[];
  cables: Cable[];
  trainer: TrainerState;
  scope: ScopeState;
  gen: GenState;
  meter: MeterState;
  sim: SimSettings;
}

let uid = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(uid++).toString(36)}`;

export const defaultTrainer = (): TrainerState => ({
  power: false, vpos: 0, vneg: 0, vr1: 0.5, vr2: 0.5, fgFreq: 1000, fgWave: 'sine', fgAmp: 2,
  cntExt: false, cntMode: 'freq', sw: Array(16).fill(false), pulse: [false, false],
});
export const defaultScope = (): ScopeState => ({
  power: false,
  ch: [0, 1, 2, 3].map((i) => ({ on: i === 0, vdiv: 1, pos: 0, coupling: 'DC' as Coupling, probe: 10 as const, bw20: false, invert: false })),
  sdiv: 2e-4, hpos: 0, trig: { src: 0, level: 0, slope: 'rise', mode: 'auto' }, run: 'run', menu: 'ch', sel: 0, page: 0, hide: false, mq: 0, zoom: 1,
  meas: [], cursor: { mode: 'off', a: -2, b: 2, src: 0, active: 0 }, acq: 'normal', math: { on: false, op: '-', a: 0, b: 1, vdiv: 1, pos: 0 },
});
const genCh = (): GenChannel => ({ on: false, wave: 'sine', freq: 1000, amp: 0.2, offset: 0, phase: 0, duty: 50, symmetry: 50, load: 'HighZ' });
export const defaultGen = (): GenState => ({ power: false, model: 'HDG3022B', ch: [genCh(), genCh()], sel: 0, menu: 'setting', field: 'freq', digit: 2, entry: '', msg: '' });
export const defaultMeter = (): MeterState => ({ range: 'OFF', zero: 1, fuse: true });

export const defaultPlace = (): Bench['place'] => ({
  trainer: { x: -4, z: 10, ry: 0 }, scope: { x: 17, z: -20, ry: -4 }, gen: { x: -22, z: -20, ry: 6 }, meter: { x: 27, z: 9, ry: -6 },
});

export const defaultBench = (): Bench => ({
  place: defaultPlace(),
  parts: [],
  cables: [],
  trainer: defaultTrainer(), scope: defaultScope(), gen: defaultGen(), meter: defaultMeter(),
  sim: { realistic: false, speed: 1, running: true },
});
