import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openDb, type Db } from '@certihelp/core';
import { createTestUser } from '@certihelp/core/testing';
import { createServer } from '../src/server';

let dir: string | undefined;

// One temp directory per test process, removed when the process exits.
process.on('exit', () => {
  if (dir) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
});

/** Fresh database in a temp FILE (same storage path as the app). */
export async function createTestDb(): Promise<Db> {
  dir ??= mkdtempSync(join(tmpdir(), 'certihelp-mcp-test-'));
  const file = join(dir, `${randomUUID()}.db`).replace(/\\/g, '/');
  return openDb({ url: `file:${file}` });
}

export interface Harness {
  client: Client;
  db: Db;
  /** The account this server works for (createTestUser row). */
  userId: string;
  close: () => Promise<void>;
}

/**
 * Connects a real MCP client to createServer() over an in-memory transport.
 * Uses a fresh temp-file DB with one test user unless `db` and `userId` are given.
 */
export async function connectInMemory(opts: { db?: Db; userId?: string } = {}): Promise<Harness> {
  const db = opts.db ?? (await createTestDb());
  const userId = opts.userId ?? (await createTestUser(db, 'owner@test.dev'));
  const server = createServer(db, { userId });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'certihelp-test-client', version: '0.0.0' });
  await client.connect(clientTransport);
  return {
    client,
    db,
    userId,
    close: async () => {
      await client.close();
      await server.close();
      if (!opts.db) db.close(); // a shared DB is closed by its owner
    },
  };
}

type TextResult = { content: { type: string; text?: string }[]; isError?: boolean };

/** Parses the JSON text payload of a tool result. */
export function payload<T = any>(result: unknown): T {
  const r = result as TextResult;
  const first = r.content[0];
  if (!first || first.type !== 'text' || first.text === undefined) throw new Error('expected text content');
  return JSON.parse(first.text) as T;
}
