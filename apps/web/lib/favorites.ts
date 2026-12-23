import 'server-only';
import { cookies } from 'next/headers';
import { listFavoriteCertIds } from '@certihelp/core';
import { getDb } from './db';
import type { SessionUser } from './session';

/** Cookie that mirrors the signed-out favorites (localStorage is the client's copy), so server pages can filter. */
export const FAVORITES_COOKIE = 'certihelp_fav';

/** Parses the cookie value "12,15,3" into ids. Anything malformed is ignored. */
export function parseFavoriteCookie(value: string | undefined): number[] {
  if (!value) return [];
  return [...new Set(value.split(',').map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
}

/** The favorites of the current visitor: from the database when signed in, otherwise from the cookie. */
export async function getFavoriteCertIds(user: SessionUser | null): Promise<number[]> {
  if (user) return listFavoriteCertIds(await getDb(), user.id);
  return parseFavoriteCookie((await cookies()).get(FAVORITES_COOKIE)?.value);
}
