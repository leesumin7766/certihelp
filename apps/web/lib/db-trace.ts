import 'server-only';
import { cache } from 'react';
import {
  dbTraceEnabled,
  newDbTrace,
  runWithDbTrace,
  traceElapsedMs,
  type DbTrace,
} from '@certihelp/core';

/**
 * Per-request round-trip counter for the web app (see packages/core/src/db-trace.ts and the README "성능 메모").
 *
 * React `cache()` gives the layout and the page of one request the same DbTrace object, so the page's log line
 * includes the layout's queries too. Everything here is a no-op unless CERTIHELP_DB_DEBUG=1.
 */
const requestTrace = cache((): DbTrace => newDbTrace());

/** Runs fn with this request's trace active. Used around the layout's data reads (they are not logged themselves). */
export function traceLayout<T>(fn: () => Promise<T>): Promise<T> {
  if (!dbTraceEnabled()) return fn();
  return runWithDbTrace(requestTrace(), fn);
}

type Params = Record<string, string | string[] | undefined>;

function labelFor(route: string, params: Params, search: Params): string {
  const path = route.replace(/\[(\w+)\]/g, (_, key: string) => {
    const v = params[key];
    return Array.isArray(v) ? v.join('/') : (v ?? '');
  });
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    if (typeof v === 'string') q.set(k, v);
  }
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * Wraps a page component. The route template (for example "/exams/[id]") is filled from the props' `params` and
 * `searchParams`, and one `[db]` line is written when the page's own function completes. Pass-through when disabled.
 */
export function tracePage<P extends { params?: Promise<Params>; searchParams?: Promise<Params> }, R>(
  route: string,
  fn: (props: P) => Promise<R>,
): (props: P) => Promise<R> {
  return async (props: P) => {
    if (!dbTraceEnabled()) return fn(props);
    const params = props.params ? await props.params : {};
    const search = props.searchParams ? await props.searchParams : {};
    const trace = requestTrace();
    return runWithDbTrace(trace, async () => {
      try {
        return await fn(props);
      } finally {
        logTrace(labelFor(route, params, search), trace);
      }
    });
  };
}

/** Wraps a route handler (GET/POST). The label is the request path. */
export function traceRoute<A extends unknown[], R>(fn: (req: Request, ...rest: A) => Promise<R>): (req: Request, ...rest: A) => Promise<R> {
  return async (req: Request, ...rest: A) => {
    if (!dbTraceEnabled()) return fn(req, ...rest);
    const trace = newDbTrace();
    const label = new URL(req.url).pathname + new URL(req.url).search;
    return runWithDbTrace(trace, async () => {
      try {
        return await fn(req, ...rest);
      } finally {
        logTrace(`${req.method} ${label}`, trace);
      }
    });
  };
}

function logTrace(label: string, trace: DbTrace): void {
  trace.finished = true;
  console.log(
    `[db] ${label} round-trips=${trace.roundTrips} waves=${trace.waves} db=${trace.dbMs.toFixed(0)}ms total=${traceElapsedMs(trace).toFixed(0)}ms`,
  );
}
