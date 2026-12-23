// What this browser lets the app do: keep its data, be installed, fill the screen.
import { create } from 'zustand';
import { getKv, listProjects, projectBlobs } from './db';
import { native } from './files';
import { installedSize } from './labs';

interface Prompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const standalone = () => typeof matchMedia !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true);
const apple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
interface S { installed: boolean; /** the browser offers its own installation dialog */ can: boolean; /** iPhone and iPad install from the share menu */ byHand: boolean; online: boolean; full: boolean; kept: boolean | null }
export const useDevice = create<S>()(() => ({ installed: false, can: false, byHand: false, online: true, full: false, kept: null }));
let offer: Prompt | null = null;

/** called before the first render: the browser fires its offer once and early */
export function startDevice() {
  const set = useDevice.setState, app = native() || standalone(); set({ installed: app, online: navigator.onLine, byHand: !app && apple() });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as Prompt; set({ can: true }); }); window.addEventListener('appinstalled', () => { offer = null; set({ can: false, installed: true }); });
  matchMedia('(display-mode: standalone)').addEventListener?.('change', () => set({ installed: standalone() }));
  for (const t of ['online', 'offline']) window.addEventListener(t, () => set({ online: navigator.onLine })); document.addEventListener('fullscreenchange', () => set({ full: !!document.fullscreenElement }));
  void navigator.storage?.persisted?.().then((kept) => set({ kept }));
}
export async function installApp(): Promise<boolean> { if (!offer) return false; const o = offer; offer = null; useDevice.setState({ can: false }); await o.prompt(); return (await o.userChoice).outcome === 'accepted'; }
/** ask the browser not to clear our data when space runs short. It may refuse, and the user can still clear it. */
export async function keepData(): Promise<boolean> { const ok = (await navigator.storage?.persist?.().catch(() => false)) ?? false; useDevice.setState({ kept: ok }); return ok; }
/** after the first saved work, without a question where the browser decides by itself */
export async function keepQuietly() { if (native() || useDevice.getState().kept || /Firefox/.test(navigator.userAgent)) return; await keepData(); }

export const canFull = () => typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && !native();
export async function toggleFull() { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); }

export interface Usage { used: number; quota: number; labs: number; projects: number; count: number }
export async function usage(): Promise<Usage> {
  const e = (await navigator.storage?.estimate?.().catch(() => null)) ?? {}, l = await listProjects().catch(() => []); let n = 0;
  for (const p of l) { n += JSON.stringify(p).length; for (const b of await projectBlobs(p.id)) n += b.data.size; } n += JSON.stringify((await getKv('experiments').catch(() => null)) ?? '').length;
  return { used: e.usage ?? 0, quota: e.quota ?? 0, labs: installedSize(), projects: n, count: l.length };
}
