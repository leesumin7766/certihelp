'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { readApiError } from '@/lib/client-api';

const REASONS = [
  { value: 'wrong_answer', label: '정답이 틀렸어요' },
  { value: 'typo', label: '오탈자가 있어요' },
  { value: 'unclear', label: '문제가 불분명해요' },
  { value: 'other', label: '기타' },
] as const;

/**
 * "문제 신고" for a shared question: a small dialog with a reason (radio) and an optional comment. POSTs to
 * /api/questions/[id]/report. One open report per user and question: a second try answers 409 ("이미 신고했습니다").
 */
export function ReportDialog({ questionId }: { questionId: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]['value']>('wrong_answer');
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const titleId = useId();
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) firstRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/questions/${questionId}/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason, comment: comment.trim() || null }),
      });
      if (res.status === 409) {
        setError('이미 신고했습니다.');
        return;
      }
      if (!res.ok) {
        setError(await readApiError(res, '신고를 접수하지 못했습니다.'));
        return;
      }
      setDone('신고가 접수되었습니다. 관리자가 검토한 뒤 반영합니다.');
      setComment('');
    } catch {
      setError('네트워크 오류로 신고하지 못했습니다.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid={`report-open-${questionId}`}
        onClick={() => {
          setDone(null);
          setError(null);
          setOpen(true);
        }}
        className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-indigo-700 hover:underline"
      >
        문제 신고
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="report-dialog" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              문제 신고
            </h2>
            {done ? (
              <div className="mt-4 space-y-4">
                <p role="status" data-testid="report-done" className="text-sm text-slate-700">
                  {done}
                </p>
                <div className="flex justify-end">
                  <button type="button" onClick={() => setOpen(false)} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                    닫기
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-slate-700">신고 사유</legend>
                  {REASONS.map((r, i) => (
                    <label key={r.value} className="flex items-center gap-2 text-sm text-slate-800">
                      <input
                        ref={i === 0 ? firstRef : undefined}
                        type="radio"
                        name={`report-reason-${questionId}`}
                        value={r.value}
                        checked={reason === r.value}
                        onChange={() => setReason(r.value)}
                        data-testid={`report-reason-${r.value}`}
                        className="h-4 w-4 accent-indigo-600"
                      />
                      {r.label}
                    </label>
                  ))}
                </fieldset>
                <div>
                  <label htmlFor={`${titleId}-comment`} className="block text-sm font-medium text-slate-700">
                    의견 (선택)
                  </label>
                  <textarea
                    id={`${titleId}-comment`}
                    rows={3}
                    maxLength={500}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    data-testid="report-comment"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                {error && (
                  <p role="alert" data-testid="report-error" className="text-sm text-red-600">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    취소
                  </button>
                  <button type="submit" disabled={pending} data-testid="report-submit" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                    {pending ? '보내는 중...' : '신고 보내기'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
