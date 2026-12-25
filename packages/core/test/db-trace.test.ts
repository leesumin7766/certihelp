import { describe, it, expect, afterEach } from 'vitest';
import { createClient } from '@libsql/client';
import { newDbTrace, runWithDbTrace, traceClient } from '../src/db-trace';

/** Restores the env vars the trace reads, so other tests are not affected. */
const saved = { debug: process.env.CERTIHELP_DB_DEBUG, latency: process.env.CERTIHELP_DB_LATENCY_MS };
afterEach(() => {
  if (saved.debug === undefined) delete process.env.CERTIHELP_DB_DEBUG;
  else process.env.CERTIHELP_DB_DEBUG = saved.debug;
  if (saved.latency === undefined) delete process.env.CERTIHELP_DB_LATENCY_MS;
  else process.env.CERTIHELP_DB_LATENCY_MS = saved.latency;
});

describe('db round-trip trace (CERTIHELP_DB_DEBUG)', () => {
  it('returns the client unchanged when the debug flag is off', () => {
    delete process.env.CERTIHELP_DB_DEBUG;
    const client = createClient({ url: ':memory:' });
    expect(traceClient(client)).toBe(client);
    client.close();
  });

  it('counts statements and transaction steps per request, and groups concurrent ones into one wave', async () => {
    process.env.CERTIHELP_DB_DEBUG = '1';
    delete process.env.CERTIHELP_DB_LATENCY_MS;
    const db = traceClient(createClient({ url: ':memory:' }));
    const trace = newDbTrace();
    await runWithDbTrace(trace, async () => {
      await db.execute('CREATE TABLE t (x INTEGER)'); // 1 round trip, wave 1
      await Promise.all([db.execute('SELECT 1'), db.execute('SELECT 2')]); // 2 round trips, one wave (wave 2)
      const tx = await db.transaction('write'); // BEGIN: 1 round trip (wave 3)
      await tx.execute('INSERT INTO t VALUES (1)'); // 1 round trip (wave 4)
      await tx.commit(); // 1 round trip (wave 5)
    });
    expect(trace.roundTrips).toBe(6);
    // The two SELECTs issued together count as one wave; everything else is sequential.
    expect(trace.waves).toBe(5);
    db.close();
  });

  it('applies CERTIHELP_DB_LATENCY_MS before each round trip', async () => {
    process.env.CERTIHELP_DB_DEBUG = '1';
    process.env.CERTIHELP_DB_LATENCY_MS = '30';
    const db = traceClient(createClient({ url: ':memory:' }));
    const started = performance.now();
    await db.execute('SELECT 1');
    await db.execute('SELECT 2');
    expect(performance.now() - started).toBeGreaterThanOrEqual(55);
    db.close();
  });
});
