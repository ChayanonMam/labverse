import { useEffect, useState } from 'react';
import type { CableKind, DeviceId, Part } from '../core/types';
/** picture of a part, drawn from its 3D model */
export function Thumb({ type, o }: { type: string; o?: Partial<Part> }) {
  const [src, set] = useState(''), key = `${type}${o?.value}${o?.variant}`;
  useEffect(() => { let live = true; void import('../scene/thumbs').then((m) => m.thumb(type, o)).then((s) => live && set(s)); return () => { live = false; }; }, [key]);
  return <span className="thumb">{src && <img src={src} alt="" draggable={false} />}</span>;
}
function Shot({ k, of, cls }: { k: string; of: (m: typeof import('../scene/thumbs')) => Promise<string>; cls: string }) {
  const [src, set] = useState(''); useEffect(() => { let live = true; void import('../scene/thumbs').then(of).then((s) => live && set(s)); return () => { live = false; }; }, [k]);
  return <span className={`thumb ${cls}`}>{src && <img src={src} alt="" draggable={false} />}</span>;
}
/** pictures of cables, their connectors and instruments, drawn from the same models as on the bench */
export const CableThumb = ({ kind, color }: { kind: CableKind; color: string }) => <Shot k={`${kind}${color}`} cls="cab" of={(m) => m.cableThumb(kind, color)} />;
export const EndThumb = ({ kind, end, color }: { kind: CableKind; end: number; color: string }) => <Shot k={`${kind}${end}${color}`} cls="tipp" of={(m) => m.endThumb(kind, end, color)} />;
export const ExampleThumb = ({ kind, color }: { kind: CableKind; color: string }) => <Shot k={`${kind}${color}`} cls="exa" of={(m) => m.exampleThumb(kind, color)} />;
export const DeviceThumb = ({ id }: { id: DeviceId }) => <Shot k={id} cls="cab" of={(m) => m.deviceThumb(id)} />;
