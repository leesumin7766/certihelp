import { describe, it, expect } from 'vitest';
import { buildQnetUrl, parseQnetResponse, QNET_KEY_REJECTED_MESSAGE, redactServiceKey } from '../lib/qnet-response';
import { extraRegLabel, syncSourceName } from '../lib/schedule-labels';

const ENCODED_KEY = 'abc%2Fdef%3D%3D';

describe('TC-SYNC-WEB-01 Q-Net API response', () => {
  it('reads a JSON page: items and totalCount', () => {
    const text = JSON.stringify({
      header: { resultCode: '00', resultMsg: 'NORMAL SERVICE' },
      body: { items: [{ qualgbCd: 'T', description: '국가기술자격 기사 (2026년도 제3회)' }], numOfRows: 50, pageNo: 1, totalCount: 151 },
    });
    expect(parseQnetResponse(text)).toEqual({
      items: [{ qualgbCd: 'T', description: '국가기술자격 기사 (2026년도 제3회)' }],
      totalCount: 151,
    });
  });

  it('an empty page (items "") reads as no items', () => {
    const text = JSON.stringify({ header: { resultCode: '00', resultMsg: 'NORMAL SERVICE' }, body: { items: '', totalCount: 0 } });
    expect(parseQnetResponse(text)).toEqual({ items: [], totalCount: 0 });
  });

  it('a JSON resultCode other than 00 is an error that names the code and message', () => {
    const text = JSON.stringify({ header: { resultCode: '03', resultMsg: 'NODATA_ERROR' }, body: {} });
    expect(() => parseQnetResponse(text)).toThrow('큐넷 API 오류 (03): NODATA_ERROR');
  });

  it('an XML body with the unregistered-key code gives the Korean key message', () => {
    const xml =
      '<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';
    expect(() => parseQnetResponse(xml)).toThrow(QNET_KEY_REJECTED_MESSAGE);
  });

  it('an XML body with the daily-limit code says to retry tomorrow', () => {
    const xml = '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>22</returnReasonCode><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>';
    expect(() => parseQnetResponse(xml)).toThrow('일일 호출 한도');
  });

  it('text that is neither JSON nor XML is reported as unreadable', () => {
    expect(() => parseQnetResponse('<html>502 bad gateway')).toThrow(); // XML branch: a generic message, no key
    expect(() => parseQnetResponse('not json')).toThrow('큐넷 API 응답을 읽을 수 없습니다.');
  });
});

describe('TC-SYNC-WEB-02 request URL and key handling', () => {
  it('inserts the encoded key as-is (not encoded a second time) and keeps the parameter order', () => {
    const url = buildQnetUrl('https://apis.data.go.kr/B490007/qualExamSchd/', ENCODED_KEY, {
      implYy: 2026,
      pageNo: 2,
      numOfRows: 50,
    });
    expect(url).toBe(
      `https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList?serviceKey=${ENCODED_KEY}&numOfRows=50&pageNo=2&dataFormat=json&implYy=2026`,
    );
  });

  it('redacts the key in every form from an error message', () => {
    const msg = `request failed: https://x/?serviceKey=${ENCODED_KEY}&a=1 and raw abc/def== and ${'abc/def=='}`;
    const out = redactServiceKey(msg, 'abc%2Fdef%3D%3D');
    expect(out).not.toContain('abc%2Fdef%3D%3D');
    expect(out).not.toContain('abc/def');
    expect(out).toContain('[서비스 키]');
  });

  it('leaves messages alone when no key is configured', () => {
    expect(redactServiceKey('plain message', undefined)).toBe('plain message');
  });
});

describe('TC-SYNC-WEB-03 schedule display labels for synced rows', () => {
  it('names the official feed for qnet rows and nothing for manual rows', () => {
    expect(syncSourceName('qnet')).toBe('큐넷(공공데이터포털)');
    expect(syncSourceName('manual')).toBeNull();
  });

  it('shows 추가 접수 windows with the start date and the end as MM.DD', () => {
    expect(extraRegLabel([])).toBeNull();
    expect(extraRegLabel([{ start: '2026-09-10', end: '2026-09-11' }])).toBe('추가 접수 2026.09.10~09.11');
    expect(
      extraRegLabel([
        { start: '2026-09-10', end: '2026-09-11' },
        { start: '2026-10-01', end: '2026-10-03' },
      ]),
    ).toBe('추가 접수 2026.09.10~09.11, 2026.10.01~10.03');
  });
});
