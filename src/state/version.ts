/** 1.10.0 is newer than 1.9.3; a pre-release suffix is older than the same version without one */
export function newer(a: string, b: string): boolean {
  const p = (s: string) => { const [n, pre] = s.replace(/^v/, '').split('-'); return { n: n.split('.').map((x) => parseInt(x, 10) || 0), pre: pre ?? null }; }, x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] ?? 0) !== (y.n[i] ?? 0)) return (x.n[i] ?? 0) > (y.n[i] ?? 0);
  return x.pre === null ? y.pre !== null : y.pre !== null && x.pre > y.pre;
}
/** does a version lie in a range such as ">=1.1.0 <2.0.0"; a range that cannot be read fits nothing */
export function inRange(v: string, range: string): boolean {
  const l = range.trim().split(/\s+/); return !!l[0] && l.every((c) => { const m = /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/.exec(c); if (!m) return false; const up = newer(v, m[2]), dn = newer(m[2], v); return m[1] === '>=' ? !dn : m[1] === '<=' ? !up : m[1] === '>' ? up : m[1] === '<' ? dn : !up && !dn; });
}
export const bytes = (n: number) => (n < 1e3 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`);
