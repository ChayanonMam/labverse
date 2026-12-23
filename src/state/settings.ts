// Settings shared by every lab, and the short messages at the top of the screen. A lab may keep its own settings under
// further keys of the same record; the shell stores them without knowing what they mean.
import { create } from 'zustand';

export interface Prefs { quality: 'low' | 'medium' | 'high' | 'ultra'; autoRes: boolean; sound: boolean; volume: number; haptic: boolean; [own: string]: unknown }
const KEY = 'labverse.settings', touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const defaults: Prefs = { quality: touch ? 'medium' : 'high', autoRes: true, sound: true, volume: 0.6, haptic: true };
const stored = (): Prefs => { try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return defaults; } };
export const useSettings = create<Prefs>()(() => stored());
export const saveSettings = (s: Partial<Prefs>) => { useSettings.setState(s); try { localStorage.setItem(KEY, JSON.stringify(useSettings.getState())); } catch { /* private window: kept for this visit */ } };

export interface Toast { id: number; kind: 'info' | 'warn' | 'bad' | 'good'; text: string; sub?: string }
let n = 0;
export const useToasts = create<{ list: Toast[] }>()(() => ({ list: [] }));
export function toast(t: Omit<Toast, 'id'>) { const id = ++n; useToasts.setState((s) => ({ list: [...s.list.filter((x) => x.text !== t.text).slice(-2), { ...t, id }] })); setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) })), t.kind === 'bad' ? 9000 : 5000); }
