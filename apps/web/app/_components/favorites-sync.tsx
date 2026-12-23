'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { clearLocalFavorites, readLocalFavorites } from '@/lib/favorites-client';

/**
 * Mounted for signed-in users. Posts the favorites kept on this device (signed-out stars) once, then clears the device
 * copy. Runs after sign-in and sign-up, on the first page the user sees signed in.
 */
export function FavoritesSync() {
  const router = useRouter();
  useEffect(() => {
    const ids = readLocalFavorites();
    if (ids.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/favorites', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ certIds: ids }),
        });
        if (!res.ok) return;
        if (cancelled) return;
        clearLocalFavorites();
        router.refresh();
      } catch {
        // Keep the device copy; the next page load tries again.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);
  return null;
}
