import { useEffect, useState } from 'react';
import type { Part } from '../core/types';
/** picture of a part, drawn from its 3D model */
export function Thumb({ type, o }: { type: string; o?: Partial<Part> }) {
  const [src, set] = useState(''), key = `${type}${o?.value}${o?.variant}`;
  useEffect(() => { let live = true; void import('../scene/thumbs').then((m) => m.thumb(type, o)).then((s) => live && set(s)); return () => { live = false; }; }, [key]);
  return <span className="thumb">{src && <img src={src} alt="" draggable={false} />}</span>;
}
