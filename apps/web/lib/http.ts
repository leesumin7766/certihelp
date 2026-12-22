import { NextResponse } from 'next/server';
import type { ZodType } from 'zod';

/** JSON error body: { error: "<Korean message>" }. */
export function apiError(
  status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502 | 504,
  message: string,
): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** Route ids: positive integers only. Returns null for anything else. */
export function parseId(raw: string): number | null {
  return /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
}

export async function readBody(req: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await req.json() };
  } catch {
    return { ok: false };
  }
}

/** Validates with zod; the message lists each failing field in Korean-friendly "field: message" form. */
export function validate<T>(schema: ZodType<T>, value: unknown): { ok: true; data: T } | { ok: false; message: string } {
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, data: r.data };
  const detail = r.error.issues
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
  return { ok: false, message: `요청 값이 올바르지 않습니다. ${detail}` };
}
