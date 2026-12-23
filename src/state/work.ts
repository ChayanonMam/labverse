// What is being worked on right now. The open lab registers here, so the shell can save before an update, warn before
// the window closes, and never reload over an experiment.
export interface Work {
  /** something is not on disk yet */
  dirty(): boolean;
  /** write everything; rejects when it could not be written */
  save(): Promise<void>;
  /** what is open, in words */
  name(): string;
}
const open = new Set<Work>(), backs: (() => boolean)[] = [];
export const onWork = (w: Work) => { open.add(w); return () => { open.delete(w); }; };
export const works = () => [...open];
export const unsaved = () => works().some((w) => w.dirty());
/** save everything that is open; throws the first failure so nothing is reloaded away */
export async function flush() { for (const w of works()) await w.save(); }

/** "back" on Android closes things one by one; the newest handler that returns true has dealt with it */
export const onBack = (f: () => boolean) => { backs.push(f); return () => { const i = backs.indexOf(f); if (i >= 0) backs.splice(i, 1); }; };
export const goBack = () => backs.slice().reverse().some((f) => f());

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (unsaved()) { void flush().catch(() => {}); e.preventDefault(); } });
