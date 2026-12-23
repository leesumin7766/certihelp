'use client';

import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readLocalFavorites, writeLocalFavorites } from '@/lib/favorites-client';
import { FOCUS_RING } from './ui';

/**
 * Star toggle for a certification (관심 자격증). Signed in: saved to the account. Signed out: saved on this device and
 * merged into the account after sign-in. The label is visible text, so the state is not shown by colour alone.
 */
export function FavoriteButton({
  certId,
  certName,
  signedIn,
  initial,
  size = 'md',
}: {
  certId: number;
  certName: string;
  signedIn: boolean;
  /** Known on the server for signed-in users (and from the cookie for others). */
  initial: boolean;
  size?: 'sm' | 'md';
}) {
  const [fav, setFav] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Signed-out visitors: the device list is the truth (the cookie may be missing in some browsers).
  useEffect(() => {
    if (!signedIn) setFav(readLocalFavorites().includes(certId));
  }, [certId, signedIn]);

  async function toggle() {
    const next = !fav;
    setFav(next);
    setError(null);
    if (!signedIn) {
      const ids = readLocalFavorites().filter((id) => id !== certId);
      writeLocalFavorites(next ? [...ids, certId] : ids);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/favorites/${certId}`, { method: next ? 'POST' : 'DELETE' });
      if (!res.ok) throw new Error('관심 자격증을 저장하지 못했습니다.');
    } catch (err) {
      setFav(!next);
      setError(err instanceof Error ? err.message : '저장하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const label = fav ? '관심 해제' : '관심 추가';
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={fav}
        aria-label={`${certName} ${label}`}
        data-testid="favorite-toggle"
        data-fav={fav ? 'true' : 'false'}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border font-medium transition-colors disabled:opacity-60 ${FOCUS_RING} ${
          size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-10 px-3.5 text-[15px]'
        } ${
          fav
            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <Star aria-hidden="true" className={`h-4 w-4 ${fav ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`} />
        {fav ? '관심 자격증' : '관심 추가'}
      </button>
      {error && (
        <span role="alert" className="mt-1 text-xs text-rose-700">
          {error}
        </span>
      )}
    </span>
  );
}
