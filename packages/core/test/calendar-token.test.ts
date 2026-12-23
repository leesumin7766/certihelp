import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  deleteUserData,
  ensureCalendarToken,
  findUserIdByCalendarToken,
  getCalendarToken,
  rotateCalendarToken,
  type Db,
} from '../src/index';

describe('캘린더 구독 토큰 (calendar feed token)', () => {
  let db: Db;
  let uid = '';

  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'token-owner@test.dev');
  });

  it('creates one random token per user and returns the same token afterwards', async () => {
    expect(await getCalendarToken(db, uid)).toBeNull();
    const first = await ensureCalendarToken(db, uid);
    expect(first.length).toBeGreaterThanOrEqual(32);
    expect(await ensureCalendarToken(db, uid)).toBe(first);
    expect(await findUserIdByCalendarToken(db, first)).toBe(uid);
  });

  it('rotating the token makes the old one unusable at once', async () => {
    const old = await ensureCalendarToken(db, uid);
    const fresh = await rotateCalendarToken(db, uid);
    expect(fresh).not.toBe(old);
    expect(await findUserIdByCalendarToken(db, old)).toBeNull();
    expect(await findUserIdByCalendarToken(db, fresh)).toBe(uid);
  });

  it('unknown and empty tokens resolve to no user', async () => {
    expect(await findUserIdByCalendarToken(db, 'nope')).toBeNull();
    expect(await findUserIdByCalendarToken(db, '')).toBeNull();
  });

  it('two users never share a token', async () => {
    const other = await createTestUser(db, 'token-other@test.dev');
    const a = await ensureCalendarToken(db, uid);
    const b = await ensureCalendarToken(db, other);
    expect(a).not.toBe(b);
  });

  it('deleting the account removes the token', async () => {
    const token = await ensureCalendarToken(db, uid);
    await deleteUserData(db, uid);
    expect(await findUserIdByCalendarToken(db, token)).toBeNull();
  });
});
