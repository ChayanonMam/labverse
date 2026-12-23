// Local storage of the user's own work. Nothing leaves the device. Projects are small JSON records; pictures and
// worksheets are blobs. This database keeps version 1 on purpose: LABVERSE 1.0.0 may still be open in another tab, or
// be brought back after a failed update, and it can only open version 1. What the app itself needs is in sysdb.ts.
import { type IDBPDatabase, openDB } from 'idb';
import type { ProjectRecord } from '../sdk/contract';

export interface BlobRec { id: string; project: string; name: string; type: string; t: number; data: Blob }
let p: Promise<IDBPDatabase> | null = null;
const db = () => (p ??= openDB('labverse', 1, {
  upgrade(d) { d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('blobs', { keyPath: 'id' }).createIndex('project', 'project'); d.createObjectStore('kv'); },
  // a future version may need the database to itself: let go, and open again when next used
  blocking(_a, _b, e) { (e.target as IDBDatabase).close(); p = null; }, terminated() { p = null; },
}).catch((e) => { p = null; throw e; }));
export const saveProject = async (x: ProjectRecord) => { await (await db()).put('projects', x); };
export const loadProject = async (id: string): Promise<ProjectRecord | undefined> => (await db()).get('projects', id);
/** every record as stored, newest first; a record nobody can name is left out of lists but stays in the database */
export const listProjects = async (): Promise<ProjectRecord[]> => ((await (await db()).getAll('projects')) as ProjectRecord[]).filter((x) => typeof x?.id === 'string' && typeof x.name === 'string').sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
export async function deleteProject(id: string) {
  const d = await db(), tx = d.transaction(['projects', 'blobs'], 'readwrite');
  await tx.objectStore('projects').delete(id);
  for (const k of await tx.objectStore('blobs').index('project').getAllKeys(id)) await tx.objectStore('blobs').delete(k);
  await tx.done;
}
export const putBlob = async (b: BlobRec) => { await (await db()).put('blobs', b); };
export const getBlob = async (id: string): Promise<BlobRec | undefined> => (await db()).get('blobs', id);
export const projectBlobs = async (id: string): Promise<BlobRec[]> => (await db()).getAllFromIndex('blobs', 'project', id);
export const deleteBlob = async (id: string) => { await (await db()).delete('blobs', id); };
export const getKv = async <T,>(k: string): Promise<T | undefined> => (await db()).get('kv', k);
export const setKv = async (k: string, v: unknown) => { await (await db()).put('kv', v, k); };
