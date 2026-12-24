import { AsyncLocalStorage } from 'node:async_hooks';
import type { Client, Transaction } from '@libsql/client';

/**
 * Opt-in round-trip accounting for local performance work (README "성능 메모").
 *
 * Enabled only with CERTIHELP_DB_DEBUG=1. When it is off, traceClient returns the client unchanged, so production
 * code paths carry no wrapper at all. CERTIHELP_DB_LATENCY_MS (local testing only, needs DEBUG too) sleeps that many
 * milliseconds before every round trip, to simulate the network distance to a remote database.
 *
 * A "round trip" is one call that would cross the network on Turso: execute, batch, executeMultiple, transaction
 * start, and each statement, commit or rollback inside a transaction. A "wave" is a group of round trips that were in
 * flight together (for example a Promise.all), so `waves` approximates the critical path.
 */

export interface DbTrace {
  roundTrips: number;
  waves: number;
  inFlight: number;
  /** Sum of the time spent in round trips (overlapping calls count more than once). */
  dbMs: number;
  startedAt: number;
  /** Set once the trace has been logged. A later query that still sees this trace in its context is stale. */
  finished?: boolean;
}

/*
 * The state lives on globalThis: Next.js can load this module more than once (one copy per server bundle), and the
 * copies must share the trace in progress.
 */
interface TraceState {
  storage: AsyncLocalStorage<DbTrace>;
  /** The request trace in progress, see runWithDbTrace. */
  active: DbTrace | undefined;
}
const traceState = ((globalThis as { __certihelpDbTrace?: TraceState }).__certihelpDbTrace ??= {
  storage: new AsyncLocalStorage<DbTrace>(),
  active: undefined,
});

/** AsyncLocalStorage of the request traces. Prefer currentDbTrace(): see the note there. */
export const dbTraceStorage = traceState.storage;

export function dbTraceEnabled(): boolean {
  return process.env.CERTIHELP_DB_DEBUG === '1';
}

export function newDbTrace(): DbTrace {
  return { roundTrips: 0, waves: 0, inFlight: 0, dbMs: 0, startedAt: performance.now() };
}

/**
 * Runs fn with `trace` as the request in progress (see currentDbTrace for why it is kept besides the ALS store).
 */
export async function runWithDbTrace<T>(trace: DbTrace, fn: () => Promise<T>): Promise<T> {
  const previous = traceState.active;
  traceState.active = trace;
  try {
    return await dbTraceStorage.run(trace, fn);
  } finally {
    traceState.active = previous;
  }
}

/**
 * The trace a query belongs to. The AsyncLocalStorage store is right for ordinary code. Kysely's single-connection
 * mutex (used by Better Auth) can, however, run a query in the context of an earlier request, so a store whose trace
 * is already logged is ignored in favour of the request in progress. Measurements are taken one request at a time;
 * concurrent requests would share the active trace.
 */
function currentDbTrace(): DbTrace | undefined {
  const stored = dbTraceStorage.getStore();
  if (stored && !stored.finished) return stored;
  return traceState.active;
}

/** Milliseconds from the trace's creation to now. */
export function traceElapsedMs(trace: DbTrace): number {
  return performance.now() - trace.startedAt;
}

function latencyMs(): number {
  const raw = Number(process.env.CERTIHELP_DB_LATENCY_MS ?? 0);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

async function roundTrip<R>(fn: () => Promise<R>): Promise<R> {
  const trace = currentDbTrace();
  if (trace) {
    trace.roundTrips++;
    if (trace.inFlight === 0) trace.waves++;
    trace.inFlight++;
  }
  const started = performance.now();
  try {
    const delay = latencyMs();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    return await fn();
  } finally {
    if (trace) {
      trace.inFlight--;
      trace.dbMs += performance.now() - started;
    }
  }
}

/** Proxy that binds every method to the real object and routes the listed ones through `wrap`. */
function proxyWith<T extends object>(target: T, wrap: Record<string, (orig: (...args: unknown[]) => unknown, args: unknown[]) => unknown>): T {
  return new Proxy(target, {
    get(obj, prop) {
      const value = Reflect.get(obj, prop, obj);
      if (typeof value !== 'function') return value;
      const bound = (value as (...args: unknown[]) => unknown).bind(obj);
      const wrapper = typeof prop === 'string' ? wrap[prop] : undefined;
      if (!wrapper) return bound;
      return (...args: unknown[]) => wrapper(bound, args);
    },
  });
}

const TX_WRAP: Record<string, (orig: (...args: unknown[]) => unknown, args: unknown[]) => unknown> = {
  execute: (orig, args) => roundTrip(async () => orig(...args)),
  batch: (orig, args) => roundTrip(async () => orig(...args)),
  executeMultiple: (orig, args) => roundTrip(async () => orig(...args)),
  commit: (orig) => roundTrip(async () => orig()),
  rollback: (orig) => roundTrip(async () => orig()),
};

const CLIENT_WRAP: Record<string, (orig: (...args: unknown[]) => unknown, args: unknown[]) => unknown> = {
  execute: (orig, args) => { console.log('[dbg-x]', 'execute', String((args[0] as {sql?:string})?.sql ?? args[0]).slice(0,80), new Error().stack?.split('\n').slice(2,6).map(l=>l.trim().slice(3,90)).join(' | ')); return roundTrip(async () => orig(...args)); },
  batch: (orig, args) => { console.log('[dbg-x]', 'batch', JSON.stringify(args[0]).slice(0,120)); return roundTrip(async () => orig(...args)); },
  executeMultiple: (orig, args) => roundTrip(async () => orig(...args)),
  transaction: (orig, args) =>
    roundTrip(async () => proxyWith((await orig(...args)) as Transaction, TX_WRAP)),
};

/** Returns the client unchanged unless CERTIHELP_DB_DEBUG=1, in which case round trips are counted (and delayed). */
export function traceClient(client: Client): Client {
  if (!dbTraceEnabled()) return client;
  return proxyWith(client, CLIENT_WRAP) as Client;
}
