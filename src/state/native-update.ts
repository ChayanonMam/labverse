// Updates of the optional Android package: the latest release of a public GitHub repository is read, then a native
// plugin downloads the APK, checks its SHA-256, package name and signing certificate, and hands it to the installer.
import { native } from './files';
export const UPDATE_REPO: string = typeof __UPDATE_REPO__ === 'undefined' ? '' : __UPDATE_REPO__;
export interface Apk { version: string; notes: string; url: string; sha256: string; size: number }
/** pick the APK and its published hash out of GitHub's answer; without a hash there is no update */
export function parseRelease(j: any): Apk {
  const as: any[] = Array.isArray(j?.assets) ? j.assets : [], apk = as.find((a) => /\.apk$/i.test(a.name ?? '')); if (!j?.tag_name || !apk) throw new Error('รุ่นล่าสุดไม่มีไฟล์ APK');
  const d = /^sha256:([0-9a-f]{64})$/i.exec(apk.digest ?? '')?.[1] ?? /\b([0-9a-f]{64})\b/i.exec(j.body ?? '')?.[1]; if (!d) throw new Error('รุ่นล่าสุดไม่มีค่า SHA-256 จึงไม่ติดตั้งให้');
  if (!/^https:\/\/(github\.com|objects\.githubusercontent\.com)\//.test(apk.browser_download_url ?? '')) throw new Error('ที่อยู่ไฟล์ไม่ได้อยู่บน GitHub');
  return { version: String(j.tag_name).replace(/^v/, ''), notes: String(j.body ?? '').slice(0, 4000), url: apk.browser_download_url, sha256: d.toLowerCase(), size: apk.size ?? 0 };
}
interface Updater { download(o: { url: string; sha256: string }): Promise<{ path: string }>; install(o: { path: string }): Promise<void>; cleanup(): Promise<void>; addListener(e: 'progress', f: (p: { ratio: number }) => void): Promise<{ remove: () => void }> }
let plug: Updater | null = null; const updater = async () => (plug ??= (await import('@capacitor/core')).registerPlugin<Updater>('Updater'));
export const cleanApk = () => { if (native()) void updater().then((u) => u.cleanup()).catch(() => {}); };
export async function latestApk(): Promise<Apk | null> {
  if (!UPDATE_REPO) throw new Error('แอปรุ่นนี้ยังไม่ได้กำหนดที่เก็บรุ่นใหม่บน GitHub');
  const r = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (r.status === 404) return null; if (!r.ok) throw new Error(`GitHub ตอบกลับ ${r.status}`); return parseRelease(await r.json());
}
/** returns the function that starts the system installer */
export async function fetchApk(a: Apk, progress: (r: number) => void): Promise<() => Promise<void>> { const u = await updater(), l = await u.addListener('progress', (p) => progress(p.ratio)); try { const { path } = await u.download({ url: a.url, sha256: a.sha256 }); return () => u.install({ path }); } finally { l.remove(); } }
