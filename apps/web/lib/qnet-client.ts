import 'server-only';
import type { FetchQnetPage, QnetPage } from '@certihelp/core';
import { QNET_KEY_MISSING_MESSAGE, buildQnetUrl, parseQnetResponse, redactServiceKey } from './qnet-response';

/** 공공데이터포털 국가자격 시험일정 조회 서비스 (한국산업인력공단). */
export const DEFAULT_QNET_BASE_URL = 'https://apis.data.go.kr/B490007/qualExamSchd';
const TIMEOUT_MS = 20_000;
/** Attempts per page: the first try and two retries, with a short backoff between them. */
const ATTEMPTS = 3;
const BACKOFF_MS = [1_000, 2_000];

/** The service key as the operator pasted it (the 일반 인증키 Encoding value). It is inserted into the URL as-is. */
function serviceKey(): string | undefined {
  return process.env.DATA_GO_KR_SERVICE_KEY?.trim() || undefined;
}

/** True when DATA_GO_KR_SERVICE_KEY has a value. The value itself is never shown. */
export function qnetKeyConfigured(): boolean {
  return serviceKey() !== undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetches one page. Network errors, timeouts and HTTP 5xx are retried with backoff; API-level errors (resultCode, XML
 * error bodies) are not, because retrying does not change them. Errors never contain the service key.
 */
export const fetchQnetPage: FetchQnetPage = async ({ implYy, pageNo, numOfRows }): Promise<QnetPage> => {
  const key = serviceKey();
  if (!key) throw new Error(QNET_KEY_MISSING_MESSAGE);
  const base = process.env.DATA_GO_KR_BASE_URL?.trim() || DEFAULT_QNET_BASE_URL;
  const url = buildQnetUrl(base, key, { implYy, pageNo, numOfRows });

  let lastError: unknown;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(BACKOFF_MS[attempt - 1]);
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    } catch (err) {
      lastError = new Error(`큐넷 API 연결 실패 (${implYy}년 ${pageNo}페이지): ${redactServiceKey(messageOf(err), key)}`);
      continue;
    }
    if (res.status >= 500) {
      lastError = new Error(`큐넷 API HTTP ${res.status} (${implYy}년 ${pageNo}페이지)`);
      continue;
    }
    if (!res.ok) throw new Error(`큐넷 API HTTP ${res.status} (${implYy}년 ${pageNo}페이지)`);
    const text = await res.text();
    try {
      return parseQnetResponse(text);
    } catch (err) {
      throw new Error(redactServiceKey(messageOf(err), key));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('큐넷 API 호출에 실패했습니다.');
};

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
