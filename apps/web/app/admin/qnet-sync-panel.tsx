'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export interface QnetLastRun {
  startedAt: string;
  finishedAt: string | null;
  ok: boolean;
  inserted: number;
  updated: number;
  error: string | null;
}

/** Korean date-time in Seoul, e.g. "2026.12.20 03:00". Input is an ISO timestamp. */
function when(iso: string): string {
  return new Date(iso).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

const buttonClass =
  'inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium whitespace-nowrap text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60';

/**
 * Admin: status of the official schedule sync (Q-Net via 공공데이터포털) and a button to run it now. The daily run is a
 * Vercel Cron job; this panel shows its last result. The service key is shown as configured / not configured only.
 */
export function QnetSyncPanel({ lastRun, keyConfigured }: { lastRun: QnetLastRun | null; keyConfigured: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function runNow() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/sync-schedules', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setMessage(`동기화 완료: 추가 ${json.inserted}건, 변경 ${json.updated}건, 변경 없음 ${json.unchanged}건.`);
      } else {
        setMessage(`동기화 실패: ${json.error ?? '다시 시도하세요.'}`);
      }
      router.refresh();
    } catch {
      setMessage('동기화 요청을 보내지 못했습니다. 연결을 확인하고 다시 시도하세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="qnet-sync-heading" className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="qnet-sync-heading" className="text-lg font-semibold">
            공식 일정 자동 동기화 (큐넷)
          </h2>
          <p className="text-sm text-slate-600">
            자동 동기화: 매일 03:00 (한국 시간). 국가기술자격 정기 회차만 가져오며, 관리자가 직접 입력한 일정은 바꾸지 않습니다.
          </p>
        </div>
        <button type="button" className={buttonClass} onClick={runNow} disabled={busy || !keyConfigured}>
          {busy ? '동기화 중…' : '지금 동기화'}
        </button>
      </div>

      <dl className="grid gap-1 text-sm text-slate-700 sm:grid-cols-[auto_1fr] sm:gap-x-4">
        <dt className="text-slate-500">서비스 키</dt>
        <dd data-testid="qnet-key-status">
          {keyConfigured ? '설정됨' : '미설정 (Vercel 환경 변수 DATA_GO_KR_SERVICE_KEY를 넣어야 동기화됩니다)'}
        </dd>
        <dt className="text-slate-500">마지막 실행</dt>
        <dd data-testid="qnet-last-run">
          {lastRun ? (
            lastRun.ok ? (
              <>
                {when(lastRun.startedAt)} · 성공 · 추가 {lastRun.inserted}건, 변경 {lastRun.updated}건
              </>
            ) : (
              <span className="text-rose-700">
                {when(lastRun.startedAt)} · 실패: {lastRun.error ?? '알 수 없는 오류'}
              </span>
            )
          ) : (
            '아직 실행하지 않았습니다'
          )}
        </dd>
      </dl>

      {message && (
        <p role="status" className="rounded-md bg-slate-100 px-4 py-2 text-sm text-slate-800">
          {message}
        </p>
      )}
    </section>
  );
}
