// What the app needs for itself: which lab files are on the device, recovery points of projects, and the last list of
// labs seen online. Kept apart from the user's work so that losing or rebuilding it never costs a project.
import { type IDBPDatabase, openDB } from 'idb';
import type { LabManifest, ProjectRecord } from '../sdk/contract';

/** one downloaded version of a lab; the files are in the cache of the same name */
export interface Install { key: string; id: string; version: string; manifest: LabManifest; ready: boolean; at: number; /** why this version is not used although it is complete */ bad?: string }
/** a project as it was at some moment. Pictures are not copied, only the record that points at them. */
export interface Point { id: string; project: string; t: number; why: 'open' | 'save' | 'update' | 'restore'; record: ProjectRecord }

let p: Promise<IDBPDatabase> | null = null;
const db = () => (p ??= openDB('labverse-sys', 1, {
  upgrade(d) { d.createObjectStore('labs', { keyPath: 'key' }); d.createObjectStore('points', { keyPath: 'id' }).createIndex('project', 'project'); d.createObjectStore('kv'); },
  blocking(_a, _b, e) { (e.target as IDBDatabase).close(); p = null; }, terminated() { p = null; },
}).catch((e) => { p = null; throw e; }));

export const installs = async (): Promise<Install[]> => (await db()).getAll('labs');
export const putInstall = async (x: Install) => { await (await db()).put('labs', x); };
export const dropInstall = async (key: string) => { await (await db()).delete('labs', key); };
export const getSys = async <T,>(k: string): Promise<T | undefined> => (await db()).get('kv', k);
export const setSys = async (k: string, v: unknown) => { await (await db()).put('kv', v, k); };

/** recovery points kept for each project */
export const KEEP = 6;
export const points = async (project: string): Promise<Point[]> => ((await (await db()).getAllFromIndex('points', 'project', project)) as Point[]).sort((a, b) => b.t - a.t);
/** remember a project as it is now; nothing is added when it has not changed since the last point */
export async function keepPoint(record: ProjectRecord, why: Point['why']): Promise<void> {
  const l = await points(record.id); if (l[0]?.record.updated === record.updated) return; const t = Date.now(), d = await db();
  await d.put('points', { id: `${record.id}-${t.toString(36)}${Math.random().toString(36).slice(2, 5)}`, project: record.id, t, why, record: structuredClone(record) } satisfies Point);
  for (const x of l.slice(KEEP - 1)) await d.delete('points', x.id);
}
export async function dropPoints(project: string) { const d = await db(); for (const x of await points(project)) await d.delete('points', x.id); }
/** a point the user asked for by pressing save */
export const savePoint = (r: ProjectRecord) => keepPoint(r, 'save');
