import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Client, createClient } from '@libsql/client';
import { Kysely } from 'kysely';
import { LibsqlDialect } from '../lib/libsql-dialect';

interface Schema {
  t: { id: number; v: string };
  user: { id: string; name: string; email: string };
}

describe('LibsqlDialect (temp file database)', () => {
  let dir: string;
  let client: Client;
  let db: Kysely<Schema>;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'certihelp-dialect-'));
    const url = `file:${join(dir, 'dialect.db').replace(/\\/g, '/')}`;
    client = createClient({ url, intMode: 'number', timeout: 5000 });
    await client.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL)');
    await client.execute('CREATE TABLE "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL)');
    db = new Kysely<Schema>({ dialect: new LibsqlDialect(async () => client) });
  });

  afterEach(async () => {
    await db.destroy(); // closes the shared client
    rmSync(dir, { recursive: true, force: true });
  });

  const ids = async () => (await db.selectFrom('t').select('id').orderBy('id').execute()).map((r) => r.id);

  it('a) commits a transaction and rolls back one that throws', async () => {
    await db.transaction().execute(async (trx) => {
      await trx.insertInto('t').values({ id: 1, v: 'kept' }).execute();
    });
    expect(await ids()).toEqual([1]);

    await expect(
      db.transaction().execute(async (trx) => {
        await trx.insertInto('t').values({ id: 2, v: 'dropped' }).execute();
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await ids()).toEqual([1]);
  });

  it('b) a query issued outside the open transaction waits for it, and is not rolled back with it', async () => {
    let markInserted!: () => void;
    const inserted = new Promise<void>((resolve) => (markInserted = resolve));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    const tx = db.transaction().execute(async (trx) => {
      await trx.insertInto('t').values({ id: 10, v: 'X' }).execute();
      markInserted();
      await gate;
      throw new Error('abort');
    });

    await inserted;
    // Issued while the transaction is open. Kysely queues it behind the transaction, so it must not be awaited
    // before the transaction ends (that would wait forever).
    const outside = db.insertInto('t').values({ id: 20, v: 'Y' }).execute();
    release();

    await expect(tx).rejects.toThrow('abort');
    await outside;
    expect(await ids()).toEqual([20]);
  });

  it('c) maps selected columns to object keys', async () => {
    await db.insertInto('user').values({ id: 'u1', name: '가나다', email: 'u1@test.dev' }).execute();
    const row = await db
      .selectFrom('user')
      .select(['id', 'name', 'email'])
      .where('id', '=', 'u1')
      .executeTakeFirst();
    expect(row).toEqual({ id: 'u1', name: '가나다', email: 'u1@test.dev' });
    const all = await db.selectFrom('user').selectAll().execute();
    expect(all).toEqual([{ id: 'u1', name: '가나다', email: 'u1@test.dev' }]);
  });
});
