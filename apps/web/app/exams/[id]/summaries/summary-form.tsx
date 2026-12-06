'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

/** Manual summary entry: the same data Claude would save with save_summary. */
export function SummaryForm({ examId }: { examId: number }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setError(null);
    setPending(true);
    try {
      const res = await fetch(`/api/exams/${examId}/summaries`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: String(data.get('title') ?? ''), markdown: String(data.get('markdown') ?? '') }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '요약본을 저장하지 못했습니다.');
        return;
      }
      form.reset();
      router.refresh();
    } catch {
      setError('네트워크 오류로 저장하지 못했습니다.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4" data-testid="summary-form">
      <h2 className="text-base font-semibold">직접 요약본 추가</h2>
      <div>
        <label htmlFor="summary-title" className="block text-sm font-medium text-slate-700">
          제목
        </label>
        <input id="summary-title" name="title" required maxLength={200} data-testid="summary-title-input" className={inputClass} />
      </div>
      <div>
        <label htmlFor="summary-markdown" className="block text-sm font-medium text-slate-700">
          마크다운 본문
        </label>
        <textarea
          id="summary-markdown"
          name="markdown"
          required
          rows={8}
          spellCheck={false}
          data-testid="summary-markdown-input"
          className={`${inputClass} font-mono text-xs`}
          placeholder="# 제목&#10;&#10;- 핵심 내용"
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          data-testid="summary-submit"
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {pending ? '저장 중...' : '요약본 저장'}
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-700" data-testid="summary-error">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
