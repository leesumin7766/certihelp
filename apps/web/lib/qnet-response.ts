// Reads one response of the 공공데이터포털 Q-Net schedule API (B490007/qualExamSchd). Pure, so it is unit-tested; the
// HTTP call lives in qnet-client.ts (server-only).
import type { QnetPage, QnetRawItem } from '@certihelp/core';

export const QNET_KEY_MISSING_MESSAGE = 'DATA_GO_KR_SERVICE_KEY 환경 변수가 설정되지 않았습니다.';
export const QNET_KEY_REJECTED_MESSAGE =
  '공공데이터포털 서비스 키가 등록되지 않았거나 올바르지 않습니다. DATA_GO_KR_SERVICE_KEY(일반 인증키 Encoding 값)를 확인하세요.';

/**
 * Reads a JSON or XML response body.
 * - JSON: { header: { resultCode, resultMsg }, body: { items, totalCount } }. resultCode must be '00'.
 * - XML (data.go.kr sends this for gateway errors such as an unregistered key): the message is turned into a Korean error.
 * The thrown messages never contain the service key.
 */
export function parseQnetResponse(bodyText: string): QnetPage {
  const trimmed = bodyText.trim();
  if (trimmed.startsWith('<')) throw xmlError(trimmed);

  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    throw new Error('큐넷 API 응답을 읽을 수 없습니다.');
  }
  const root = json as { header?: { resultCode?: unknown; resultMsg?: unknown }; body?: { items?: unknown; totalCount?: unknown } };
  const code = String(root.header?.resultCode ?? '');
  if (code !== '00') {
    const msg = String(root.header?.resultMsg ?? '알 수 없는 오류');
    throw new Error(`큐넷 API 오류 (${code || '코드 없음'}): ${msg}`);
  }
  return { items: readItems(root.body?.items), totalCount: Number(root.body?.totalCount ?? 0) || 0 };
}

/** items may be an array, an object holding an `item` array (the XML shape), or "" when a page is empty. */
function readItems(raw: unknown): QnetRawItem[] {
  if (Array.isArray(raw)) return raw as QnetRawItem[];
  if (raw && typeof raw === 'object' && 'item' in raw) {
    const inner = (raw as { item: unknown }).item;
    if (Array.isArray(inner)) return inner as QnetRawItem[];
    if (inner && typeof inner === 'object') return [inner as QnetRawItem];
  }
  return [];
}

function xmlError(xml: string): Error {
  const reason = /<returnReasonCode>\s*([^<]*?)\s*<\/returnReasonCode>/.exec(xml)?.[1] ?? '';
  const auth = /<returnAuthMsg>\s*([^<]*?)\s*<\/returnAuthMsg>/.exec(xml)?.[1] ?? '';
  const err = /<errMsg>\s*([^<]*?)\s*<\/errMsg>/.exec(xml)?.[1] ?? '';
  const detail = auth || err || reason || 'UNKNOWN';
  // data.go.kr codes: 30 = SERVICE_KEY_IS_NOT_REGISTERED_ERROR, 22 = daily request limit exceeded.
  if (reason === '30' || /SERVICE_KEY/i.test(detail)) return new Error(QNET_KEY_REJECTED_MESSAGE);
  if (reason === '22' || /REQUESTS_EXCEEDS/i.test(detail)) {
    return new Error('공공데이터포털 일일 호출 한도를 넘었습니다. 내일 다시 시도하세요.');
  }
  return new Error(`큐넷 API 오류: ${detail}`);
}

/**
 * Removes every form of the service key from a message (the raw value, its decoded form and any URL-encoded form), so a
 * network error that echoes the request URL cannot leak it into sync_runs or a response.
 */
export function redactServiceKey(message: string, serviceKey: string | undefined): string {
  if (!serviceKey) return message;
  const forms = new Set([serviceKey, safeDecode(serviceKey), encodeURIComponent(safeDecode(serviceKey))]);
  let out = message;
  for (const f of forms) if (f) out = out.split(f).join('[서비스 키]');
  return out;
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** Request URL for one page. The key is already URL-encoded, so it is not encoded again. */
export function buildQnetUrl(
  base: string,
  key: string,
  args: { implYy: number; pageNo: number; numOfRows: number },
): string {
  const query = [
    `serviceKey=${key}`,
    `numOfRows=${args.numOfRows}`,
    `pageNo=${args.pageNo}`,
    'dataFormat=json',
    `implYy=${args.implYy}`,
  ].join('&');
  return `${base.replace(/\/+$/, '')}/getQualExamSchdList?${query}`;
}
