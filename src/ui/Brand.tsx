import { useEffect, useState } from 'react';
import hero from '../assets/hero.webp';
import mark from '../assets/mark.webp';
import { getBlob } from '../state/db';
import { useBlobUrl } from './bits';
export function Brand({ small }: { small?: boolean }) { return <span className={`brand${small ? ' small' : ''}`}><img src={mark} alt="" width={small ? 34 : 44} height={small ? 34 : 44} /><b>LAB<em>VERSE</em></b></span>; }
/** picture of a project's bench, taken when it was last closed */
export function BenchPic({ id, alt }: { id: string; alt: string }) { const [b, set] = useState<Blob | null>(null), u = useBlobUrl(b); useEffect(() => { let live = true; const get = () => void getBlob(`T${id}`).then((x) => live && set(x?.data ?? null)); get(); window.addEventListener('labverse-thumb', get); return () => { live = false; window.removeEventListener('labverse-thumb', get); }; }, [id]); return u ? <img src={u} alt={alt} /> : <img src={hero} alt={alt} className="faint" />; }
