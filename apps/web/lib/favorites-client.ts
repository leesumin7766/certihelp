// Signed-out favorites live in localStorage (the device copy) and in a cookie of the same ids (so the server can render
// the 관심 filter). Client-only. The list is merged into the account right after sign-in (favorites-sync.tsx).
export const FAVORITES_KEY = 'certihelp.favorites.v1';
export const FAVORITES_COOKIE_NAME = 'certihelp_fav';

export function readLocalFavorites(): number[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is number => Number.isInteger(v) && v > 0) : [];
  } catch {
    return [];
  }
}

export function writeLocalFavorites(ids: number[]): void {
  const unique = [...new Set(ids)];
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(unique));
  } catch {
    // Storage can be full or disabled (private mode). The cookie still carries the list for this browser.
  }
  const value = unique.join(',');
  // One year, site-wide, readable by the server; no personal data beyond certification ids.
  document.cookie = value
    ? `${FAVORITES_COOKIE_NAME}=${value}; path=/; max-age=31536000; samesite=lax`
    : `${FAVORITES_COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
}

export function clearLocalFavorites(): void {
  writeLocalFavorites([]);
}
