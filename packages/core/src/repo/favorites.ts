import { type Db } from '../db';
import { all, get, nowIso } from './util';

/** Certification ids the user marked as 관심 자격증, oldest mark first. */
export async function listFavoriteCertIds(db: Db, userId: string): Promise<number[]> {
  const rows = await all<{ cert_id: number }>(
    db,
    'SELECT cert_id FROM user_favorites WHERE user_id = ? ORDER BY created_at, cert_id',
    userId,
  );
  return rows.map((r) => Number(r.cert_id));
}

/** Marks a certification as a favorite. Marking it twice is a no-op. Throws when the certification does not exist. */
export async function addFavorite(db: Db, userId: string, certId: number): Promise<void> {
  const cert = await get(db, 'SELECT 1 AS x FROM certifications WHERE id = ?', certId);
  if (!cert) throw new Error('자격증을 찾을 수 없습니다');
  await db.execute({
    sql: 'INSERT OR IGNORE INTO user_favorites (user_id, cert_id, created_at) VALUES (?, ?, ?)',
    args: [userId, certId, nowIso()],
  });
}

/** Removes a favorite. Returns false when it was not a favorite. */
export async function removeFavorite(db: Db, userId: string, certId: number): Promise<boolean> {
  const res = await db.execute({
    sql: 'DELETE FROM user_favorites WHERE user_id = ? AND cert_id = ?',
    args: [userId, certId],
  });
  return Number(res.rowsAffected) > 0;
}

/**
 * Adds favorites kept on the device before sign-in (the client posts them once). Unknown certification ids are skipped,
 * so a stale local list cannot fail the request. Returns how many were added.
 */
export async function mergeFavorites(db: Db, userId: string, certIds: unknown): Promise<number> {
  if (!Array.isArray(certIds)) return 0;
  const ids = [...new Set(certIds.filter((v): v is number => Number.isInteger(v) && v > 0))];
  let added = 0;
  for (const certId of ids) {
    const exists = await get(db, 'SELECT 1 AS x FROM certifications WHERE id = ?', certId);
    if (!exists) continue;
    const res = await db.execute({
      sql: 'INSERT OR IGNORE INTO user_favorites (user_id, cert_id, created_at) VALUES (?, ?, ?)',
      args: [userId, certId, nowIso()],
    });
    added += Number(res.rowsAffected);
  }
  return added;
}
