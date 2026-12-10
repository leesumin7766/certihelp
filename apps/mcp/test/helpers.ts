import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openDb, type Db } from '@certihelp/core';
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
  close: () => Promise<void>;
}

/** Connects a real MCP client to createServer() over an in-memory transport, on a fresh temp-file DB. */
export async function connectInMemory(): Promise<Harness> {
  const db = await createTestDb();
  const server = createServer(db);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'certihelp-test-client', version: '0.0.0' });
  await client.connect(clientTransport);
  return {
    client,
    db,
    close: async () => {
      await client.close();
      await server.close();
      db.close();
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
