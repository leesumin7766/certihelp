import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createExam, openDb, type Db } from '@certihelp/core';
import { createTestUser } from '@certihelp/core/testing';
import { payload } from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const DIST_ENTRY = join(here, '..', 'dist', 'index.js');

describe('TC-MCP-08 built dist/index.js over stdio', () => {
  let dir: string;
  let dbPath: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'certihelp-mcp-'));
    dbPath = join(dir, 'test.db');
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs as a stdio server and answers list_exams from the configured DB', async () => {
    expect(existsSync(DIST_ENTRY)).toBe(true);

    // Seed one exam into the temp DB, then close it so the child process owns the file.
    const seed: Db = await openDb({ url: `file:${dbPath.replace(/\\/g, '/')}` });
    const owner = await createTestUser(seed, 'stdio@test.dev');
    await createExam(seed, owner, { name: 'stdio 시험' });
    seed.close();

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [DIST_ENTRY],
      env: {
        ...(process.env as Record<string, string>),
        CERTIHELP_DB_URL: `file:${dbPath.replace(/\\/g, '/')}`,
        CERTIHELP_USER_EMAIL: 'stdio@test.dev',
      },
      stderr: 'ignore',
    });
    const client = new Client({ name: 'certihelp-stdio-test', version: '0.0.0' });
    try {
      await client.connect(transport);
      const res = await client.callTool({ name: 'list_exams', arguments: {} });
      expect(res.isError).toBeFalsy();
      const body = payload(res);
      expect(body.count).toBe(1);
      expect(body.exams[0].name).toBe('stdio 시험');
    } finally {
      await client.close();
    }
  }, 30000);
});
