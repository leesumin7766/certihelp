import { describe, expect, it } from 'vitest';
import { createTestUser } from '@certihelp/core/testing';
import { resolveUser, UserResolutionError } from '../src/user';
import { createTestDb } from './helpers';

describe('stdio server user resolution', () => {
  it('uses CERTIHELP_USER_EMAIL when it matches an account', async () => {
    const db = await createTestDb();
    const a = await createTestUser(db, 'a@test.dev');
    await createTestUser(db, 'b@test.dev');
    expect((await resolveUser(db, { CERTIHELP_USER_EMAIL: 'A@test.dev' })).id).toBe(a);
    db.close();
  });

  it('fails when CERTIHELP_USER_EMAIL matches no account', async () => {
    const db = await createTestDb();
    await createTestUser(db, 'a@test.dev');
    await expect(resolveUser(db, { CERTIHELP_USER_EMAIL: 'x@test.dev' })).rejects.toThrow(UserResolutionError);
    db.close();
  });

  it('uses the only account when no email is configured', async () => {
    const db = await createTestDb();
    const a = await createTestUser(db, 'only@test.dev');
    expect((await resolveUser(db, {})).id).toBe(a);
    db.close();
  });

  it('fails with guidance when there are no accounts or several and no email', async () => {
    const db = await createTestDb();
    await expect(resolveUser(db, {})).rejects.toThrow(/회원가입/);
    await createTestUser(db, 'a@test.dev');
    await createTestUser(db, 'b@test.dev');
    await expect(resolveUser(db, {})).rejects.toThrow(/CERTIHELP_USER_EMAIL/);
    db.close();
  });
});
