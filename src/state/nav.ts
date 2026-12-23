// Pages live in the address after "#", so the Android back button and browser history work.
import { create } from 'zustand';
export type Page = 'home' | 'experiments' | 'projects' | 'equipment' | 'settings' | 'lab';
const PAGES: Page[] = ['home', 'experiments', 'projects', 'equipment', 'settings', 'lab'];
const read = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('/'); return { page: (PAGES as string[]).includes(p) ? (p as Page) : 'home' as Page, arg: q ? decodeURIComponent(q) : null }; };
export const useNav = create<{ page: Page; arg: string | null }>()(() => (typeof location === 'undefined' ? { page: 'home', arg: null } : read()));
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => useNav.setState(read()));
export const go = (page: Page, arg: string | null = null, replace = false) => { const h = `#/${page}${arg ? '/' + encodeURIComponent(arg) : ''}`; if (replace) { history.replaceState(null, '', h); useNav.setState({ page, arg }); } else location.hash = h; };
