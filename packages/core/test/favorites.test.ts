import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  addFavorite,
  deleteUserData,
  getCertificationBySlug,
  listFavoriteCertIds,
  mergeFavorites,
  removeFavorite,
  type Db,
} from '../src/index';

describe('관심 자격증 (favorites)', () => {
  let db: Db;
  let uid = '';
  let sqld = 0;
  let adsp = 0;

  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'fav-owner@test.dev');
    sqld = (await getCertificationBySlug(db, 'sqld'))!.id;
    adsp = (await getCertificationBySlug(db, 'adsp'))!.id;
  });

  it('adds, lists in the order marked, and removes a favorite; marking twice is a no-op', async () => {
    await addFavorite(db, uid, sqld);
    await addFavorite(db, uid, adsp);
    await addFavorite(db, uid, sqld);
    expect(await listFavoriteCertIds(db, uid)).toEqual([sqld, adsp]);

    expect(await removeFavorite(db, uid, sqld)).toBe(true);
    expect(await removeFavorite(db, uid, sqld)).toBe(false);
    expect(await listFavoriteCertIds(db, uid)).toEqual([adsp]);
  });

  it('rejects a certification that does not exist', async () => {
    await expect(addFavorite(db, uid, 999_999)).rejects.toThrow('자격증을 찾을 수 없습니다');
  });

  it('favorites are private to their owner', async () => {
    const other = await createTestUser(db, 'fav-other@test.dev');
    await addFavorite(db, uid, sqld);
    expect(await listFavoriteCertIds(db, other)).toEqual([]);
    expect(await removeFavorite(db, other, sqld)).toBe(false);
  });

  it('merges the device list after sign-in: skips duplicates and unknown ids', async () => {
    await addFavorite(db, uid, sqld);
    const added = await mergeFavorites(db, uid, [sqld, adsp, 999_999, -1, 'x', adsp]);
    expect(added).toBe(1);
    expect(await listFavoriteCertIds(db, uid)).toEqual(expect.arrayContaining([sqld, adsp]));
    expect(await listFavoriteCertIds(db, uid)).toHaveLength(2);
    expect(await mergeFavorites(db, uid, 'not-a-list')).toBe(0);
  });

  it('deleting the account removes its favorites', async () => {
    await addFavorite(db, uid, sqld);
    await deleteUserData(db, uid);
    expect(await listFavoriteCertIds(db, uid)).toEqual([]);
  });
});
