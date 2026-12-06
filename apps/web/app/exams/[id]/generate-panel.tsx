'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { type ModelId, readStoredKey, readStoredModel } from '@/lib/byok';

interface Rejected {
  index: number;
  error: string;
}

interface GenerateOutcome {
  saved: number;
  rejected: Rejected[];
}

const fieldClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

/**
 * Generates questions with the user's own API key. The key is read from localStorage and sent only in
 * the x-user-api-key header; it is never put in the body, the URL, or the rendered output.
 */
export function GeneratePanel({ examId, subjects }: { examId: number; subjects: string[] }) {
  const router = useRouter();
  // undefined = not read yet (server render and first client render), null = no key, string = key.
  const [apiKey, setApiKey] = useState<string | null | undefined>(undefined);
  const [model, setModel] = useState<ModelId>('claude-haiku-5-5');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<GenerateOutcome | null>(null);

  useEffect(() => {
    setApiKey(readStoredKey());
    setModel(readStoredModel());
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!apiKey) return;
    const data = new FormData(e.currentTarget);
    const subject = String(data.get('subject') ?? '');
    const difficulty = String(data.get('difficulty') ?? '');
    const body = {
      subject: subject === '' ? undefined : subject,
      count: Number(data.get('count') ?? 5),
      difficulty: difficulty === '' ? undefined : difficulty,
      useMaterials: data.get('useMaterials') === 'on',
      model,
    };

    setError(null);
    setOutcome(null);
    setPending(true);
    try {
      const res = await fetch(`/api/exams/${examId}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-api-key': apiKey },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '문제를 생성하지 못했습니다.');
        return;
      }
      setOutcome(json as GenerateOutcome);
      router.refresh();
    } catch {
      setError('네트워크 오류로 생성하지 못했습니다.');
    } finally {
      setPending(false);
    }
  }

  if (apiKey === undefined) {
    return <div className="h-24 rounded-lg border border-slate-200 bg-white" aria-hidden="true" />;
  }

  if (apiKey === null) {
    return (
      <div data-testid="byok-no-key" className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">API 키가 설정되지 않았습니다</p>
        <p className="mt-1">
          웹에서 바로 문제를 만들려면{' '}
          <Link href="/settings" className="font-medium text-indigo-700 hover:underline">
            설정
          </Link>
          에서 본인의 Anthropic API 키를 입력하세요. 키는 이 브라우저에만 저장되고, 사용료는 본인 계정에 청구됩니다.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5" data-testid="byok-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">AI로 문제 생성 (내 API 키)</h3>
        <span className="text-xs text-slate-500">모델: {model}</span>
      </div>

      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" data-testid="byok-form">
        <div>
          <label htmlFor="gen-subject" className="block text-sm font-medium text-slate-700">
            과목
          </label>
          <select id="gen-subject" name="subject" data-testid="byok-subject" className={fieldClass} defaultValue="">
            <option value="">전체</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="gen-count" className="block text-sm font-medium text-slate-700">
            개수 (1–20)
          </label>
          <input
            id="gen-count"
            name="count"
            type="number"
            min={1}
            max={20}
            defaultValue={5}
            required
            data-testid="byok-count"
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="gen-difficulty" className="block text-sm font-medium text-slate-700">
            난이도 (선택)
          </label>
          <select id="gen-difficulty" name="difficulty" data-testid="byok-difficulty" className={fieldClass} defaultValue="">
            <option value="">섞기</option>
            <option value="easy">easy</option>
            <option value="medium">medium</option>
            <option value="hard">hard</option>
          </select>
        </div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" name="useMaterials" data-testid="byok-use-materials" className="h-4 w-4 rounded border-slate-300" />
          참고 자료 사용 (업로드한 자료를 검색해 근거로 씀)
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            data-testid="byok-generate"
            disabled={pending}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {pending ? '생성 중... (최대 2분)' : '생성 및 저장'}
          </button>
        </div>
      </form>

      {pending && (
        <p role="status" data-testid="byok-loading" className="text-sm text-slate-600">
          AI가 문제를 만들고 있습니다. 완료될 때까지 이 페이지를 닫지 마세요.
        </p>
      )}

      {error && (
        <p role="alert" data-testid="byok-error" className="text-sm text-red-700">
          {error}
        </p>
      )}

      {outcome && (
        <div data-testid="byok-result" className="space-y-2 text-sm">
          <p className="font-semibold text-slate-900">
            {outcome.saved}개 생성·저장, {outcome.rejected.length}개 거절
          </p>
          {outcome.rejected.length > 0 && (
            <ul data-testid="byok-rejected" className="list-disc space-y-1 pl-5 text-red-700">
              {outcome.rejected.map((r) => (
                <li key={r.index}>
                  index {r.index}: {r.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
