import type { Bench, PointId } from '../core/types';
import type { Stat } from '../core/parts';
import type { ScopeFrame } from './scope';

/** one step of a scripted run: change controls, wait, then measure */
export interface EvalStep { set?: Record<string, unknown>; settle: number; window: number }
export interface AcResult { f: number[]; mag: number[]; phase: number[] }

export type Req =
  | { t: 'bench'; bench: Bench }
  | { t: 'arm' }
  | { t: 'force' }
  | { t: 'forget' }
  | { t: 'pause'; on: boolean }
  | { t: 'autoscale'; id: number }
  | { t: 'eval'; id: number; bench: Bench; steps: EvalStep[]; pairs: [PointId, PointId][] }
  | { t: 'ac'; id: number; bench: Bench; out: PointId; ref: PointId; f0: number; f1: number };

export interface Frame {
  t: 'frame';
  time: number;
  /** achieved laboratory seconds per real second, averaged */
  ratio: number;
  running: boolean;
  /** null while the first averaging window is still filling */
  stats: Record<string, Stat> | null;
  scope: ScopeFrame | null;
  counter: { freq: number; th: number; tl: number } | null;
  /** parts above their rating: id -> how many times the limit */
  hot: Record<string, number>;
  error: string | null;
  steps: number;
  netCount: number;
  floating: { part: string; pin: number }[];
  clash: { a: string; b: string }[];
}
export type Res =
  | { t: 'ready'; ms: number }
  | { t: 'fatal'; message: string }
  /** the worker died and a new one is starting from the same circuit */
  | { t: 'restart'; why: string }
  | Frame
  | { t: 'damage'; part: string; why: string }
  | { t: 'fuse' }
  | { t: 'audio'; pcm: Float32Array | null; rate: number }
  | { t: 'reply'; id: number; ok: true; value: any }
  | { t: 'reply'; id: number; ok: false; message: string };
