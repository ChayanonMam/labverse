// Serializable state of a laboratory bench. Everything the user can move, plug, turn or press is here;
// 3D objects, the netlist and the simulation are all derived from it.

/** breadboard hole, trainer socket, instrument jack, `@part.pin`: the bare leg of a component, or `@cable:end`: the bare metal of another connector */
export type PointId = string;

/** pin: goes into a hole. clip and hook: close on bare metal. tip: a needle that only touches. */
export type Connector = 'pin' | 'clip' | 'hook' | 'tip' | 'banana' | 'bnc';

export type CableKind = 'jumper' | 'probe' | 'bncclip' | 'testlead' | 'banana' | 'bnc' | 'croc' | 'grabber';

/** One connector of a cable. Its identity is `cable.id:index` and never changes. Every flag is optional; none means plugged in properly. */
export interface CableEnd {
  at: PointId | null;
  /** resting place on the desk when unplugged, cm */
  rest?: [number, number, number];
  /** BNC pushed on but not turned to its stop: the contacts do not meet yet */
  loose?: true;
  /** closed on the metal of a plug that is already in this hole, so it takes no hole itself */
  over?: true;
  /** the way it points when it lies on the desk, radians */
  ry?: number;
}
/** the contacts of this connector really meet something */
export const connections = (c: Cable): [number, PointId][] => c.ends.flatMap((e, i) => (e.at ? [[i, e.at] as [number, PointId]] : []));
export const mated = (e: CableEnd | undefined): e is CableEnd & { at: PointId } => !!e?.at && !e.loose;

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
  /** which one of its kind, for telling several alike apart */
  no?: number;
  /** length of the flexible part, cm; none: cut to fit where it was placed */
  len?: number;
  /** the spring hook is off the probe: the needle can only touch */
  bare?: boolean;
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
  trig: { src: number; level: number; slope: 'rise' | 'fall' | 'both'; mode: 'auto' | 'normal'; /** s, 20 ns to 10 s */ holdoff: number };
  /** rolling display, possible from 100 ms/div */
  roll: boolean;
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
export interface Place { x: number; z: number; ry: number; /** in the cupboard, not on the bench */ away?: boolean }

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
  sdiv: 2e-4, hpos: 0, trig: { src: 0, level: 0, slope: 'rise', mode: 'auto', holdoff: 2e-8 }, roll: false, run: 'run', menu: 'ch', sel: 0, page: 0, hide: false, mq: 0, zoom: 1,
  meas: [], cursor: { mode: 'off', a: -2, b: 2, src: 0, active: 0 }, acq: 'normal', math: { on: false, op: '-', a: 0, b: 1, vdiv: 1, pos: 0 },
});
const genCh = (): GenChannel => ({ on: false, wave: 'sine', freq: 1000, amp: 0.2, offset: 0, phase: 0, duty: 50, symmetry: 50, load: 'HighZ' });
export const defaultGen = (): GenState => ({ power: false, model: 'HDG3022B', ch: [genCh(), genCh()], sel: 0, menu: 'setting', field: 'freq', digit: 2, entry: '', msg: '' });
export const defaultMeter = (): MeterState => ({ range: 'OFF', zero: 1, fuse: true });

export const defaultPlace = (): Bench['place'] => ({
  trainer: { x: -4, z: 10, ry: 0 }, scope: { x: 17, z: -20, ry: -4 }, gen: { x: -22, z: -20, ry: 6 }, meter: { x: 27, z: 9, ry: -6 },
});

/** nothing on the bench; the instruments are in the cupboard */
export const emptyBench = (): Bench => { const b = defaultBench(); for (const p of Object.values(b.place)) p.away = true; return b; };

export const defaultBench = (): Bench => ({
  place: defaultPlace(),
  parts: [],
  cables: [],
  trainer: defaultTrainer(), scope: defaultScope(), gen: defaultGen(), meter: defaultMeter(),
  sim: { realistic: false, speed: 1, running: true },
});
