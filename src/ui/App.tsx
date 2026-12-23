import { Component, type ReactNode, Suspense, useEffect } from 'react';
import { native } from '../state/files';
import { startLabs } from '../state/labs';
import { go, useNav } from '../state/nav';
import { useToasts } from '../state/settings';
import { startUpdates } from '../state/update';
import { flush, goBack } from '../state/work';
import { AskBox } from './bits';
import { Home } from './Home';
import { LabGate, OpenProject, useLabId } from './Labs';
import { Projects } from './Projects';
import { SettingsPage } from './Settings';
import { UpdateNotice } from './Updates';

class Guard extends Component<{ children: ReactNode }, { e: Error | null }> {
  override state = { e: null as Error | null }; static getDerivedStateFromError(e: Error) { return { e }; }
  // what is open is still in memory: write it down before the page is opened again
  override componentDidCatch() { void flush().catch(() => {}); }
  override render() { return this.state.e ? <div className="boot"><h2>หน้านี้หยุดทำงาน</h2><p>{this.state.e.message}</p><p>โปรเจกต์ที่บันทึกไว้ยังอยู่ในเครื่อง</p><button className="btn main" onClick={() => { location.hash = '#/home'; location.reload(); }}><span>เปิดใหม่</span></button></div> : this.props.children; }
}
function Notes() { const t = useToasts((s) => s.list); return <div className="toasts" role="status" aria-live="polite">{t.map((x) => <div key={x.id} className={`toast ${x.kind}`}><b>{x.text}</b>{x.sub && <small>{x.sub}</small>}</div>)}</div>; }
/** Android's back button: the open lab puts things away one by one, then pages close, then the app */
async function back() { const d = document.querySelector('dialog[open]') as HTMLDialogElement | null; if (d) d.dispatchEvent(new Event('cancel', { cancelable: true })); else if (goBack()) return; else if (useNav.getState().page !== 'home') go('home'); else await (await import('@capacitor/app')).App.exitApp(); }
const Opening = () => <div className="boot"><p>กำลังเปิดห้องแล็บ</p></div>;

export function App() {
  const { page, arg } = useNav(), lab = useLabId();
  useEffect(() => { localStorage.removeItem('labverse.boot'); void startLabs(); void startUpdates(); let off = () => {}; if (native()) void import('@capacitor/app').then(({ App: A }) => A.addListener('backButton', back).then((l) => { off = () => void l.remove(); })); return () => off(); }, []);
  useEffect(() => { document.querySelector('.page')?.scrollTo(0, 0); }, [page]);
  return <Guard><Suspense fallback={<Opening />}>{page === 'lab' && arg ? <OpenProject key={arg} id={arg} /> : page === 'experiments' ? <LabGate id={lab} title="การทดลอง" show={(m) => <m.pages.Experiments />} /> : page === 'equipment' ? <LabGate id={lab} title="เครื่องมือและชิ้นส่วน" show={(m) => <m.pages.Equipment />} /> : page === 'projects' ? <Projects /> : page === 'settings' ? <SettingsPage /> : <Home />}</Suspense><UpdateNotice /><Notes /><AskBox /></Guard>;
}
