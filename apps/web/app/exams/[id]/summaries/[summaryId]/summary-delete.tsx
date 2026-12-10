'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readApiError } from '@/lib/client-api';

/** Deletes a summary after a confirm step, then returns to the summary list. */
export function SummaryDeleteButton({ examId, summaryId }: { examId: number; summaryId: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/summaries/${summaryId}`, { method: 'DELETE' });
    if (!res.ok) {
      setPending(false);
      setError(await readApiError(res, '요약본을 삭제하지 못했습니다.'));
      return;
    }
    router.push(`/exams/${examId}/summaries`);
    router.refresh();
  }

  if (!confirming) {
    return (
      <button
        type="button"
        data-testid="summary-delete"
        onClick={() => setConfirming(true)}
        className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
      >
        삭제
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="summary-delete-confirm">
      <span className="text-red-700">이 요약본을 삭제할까요?</span>
      <button
        type="button"
        disabled={pending}
        onClick={() => void onDelete()}
        data-testid="summary-delete-yes"
        className="rounded-md bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"
      >
        {pending ? '삭제 중...' : '삭제'}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50">
        취소
      </button>
      {error && (
        <span role="alert" className="text-red-600">
          {error}
        </span>
      )}
    </div>
  );
}
