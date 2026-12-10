'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

interface Rejected {
  index: number;
  error: string;
}

interface ImportOutcome {
  saved: number;
  rejected: Rejected[];
}

export function ImportForm({ examId }: { examId: number }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);

  async function onSubmit() {
    setError(null);
    setOutcome(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      setError(`JSON 형식이 올바르지 않습니다: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    setPending(true);
    try {
      const res = await fetch(`/api/exams/${examId}/questions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '문제를 가져오지 못했습니다.');
        return;
      }
      setOutcome(json as ImportOutcome);
      router.refresh();
    } catch {
      setError('네트워크 오류로 가져오지 못했습니다.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <label htmlFor="import-json" className="block text-sm font-medium text-slate-700">
        문제 JSON
      </label>
      <textarea
        id="import-json"
        data-testid="import-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        spellCheck={false}
        placeholder='[{"subject": "...", "type": "multiple_choice", ...}]'
        className="w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          data-testid="import-submit"
          onClick={onSubmit}
          disabled={pending || text.trim() === ''}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {pending ? '가져오는 중...' : '가져오기'}
        </button>
      </div>
      {error && (
        <p role="alert" data-testid="import-error" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {outcome && (
        <div data-testid="import-result" className="space-y-2 rounded-md bg-slate-50 p-3 text-sm">
          <p className="font-medium">
            <span className="text-emerald-700">{outcome.saved}개 저장</span>, <span className="text-red-600">{outcome.rejected.length}개 거절</span>
          </p>
          {outcome.rejected.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-red-700">
              {outcome.rejected.map((r) => (
                <li key={r.index} data-testid="import-rejected">
                  문항 index {r.index}: {r.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
