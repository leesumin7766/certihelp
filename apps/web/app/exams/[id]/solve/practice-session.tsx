'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { answerLabel } from '@/lib/format';
import { ReportDialog } from '@/app/_components/report-dialog';
import type { AnswerResult, AttemptDetailResult, Selected } from '@/lib/types';

interface Props {
  examId: number;
  data: AttemptDetailResult;
  wrong: boolean;
}

/**
 * Where a (possibly resumed) practice attempt starts: the first unanswered question. Practice is
 * sequential, so the answered ones come first. If everything is answered, stay on the last one.
 * Answered questions carry their verdict, so the last one shows its result again.
 */
function seedPractice(questions: AttemptDetailResult['questions'], answers: AttemptDetailResult['answers']) {
  const answered = new Map(answers.filter((a) => a.selected !== null).map((a) => [a.questionId, a]));
  const firstOpen = questions.findIndex((q) => !answered.has(q.id));
  const index = firstOpen === -1 ? Math.max(questions.length - 1, 0) : firstOpen;
  const q = questions[index];
  const rec = q ? answered.get(q.id) : undefined;
  const selected = rec?.selected ?? null;
  return {
    index,
    choice: rec && q?.type === 'multiple_choice' && typeof selected === 'number' ? selected : null,
    draft: rec && q?.type === 'short_answer' && typeof selected === 'string' ? selected : '',
    result:
      rec && rec.isCorrect !== undefined && rec.answer !== undefined
        ? { isCorrect: rec.isCorrect, answer: rec.answer, explanation: rec.explanation ?? '' }
        : null,
    correctCount: [...answered.values()].filter((a) => a.isCorrect === true).length,
  };
}

export function PracticeSession({ examId, data, wrong }: Props) {
  const router = useRouter();
  const questions = data.questions;
  const [seed] = useState(() => seedPractice(data.questions, data.answers));
  const [index, setIndex] = useState(seed.index);
  const [choice, setChoice] = useState<number | null>(seed.choice);
  const [draft, setDraft] = useState(seed.draft);
  const [result, setResult] = useState<AnswerResult | null>(seed.result);
  const [correctCount, setCorrectCount] = useState(seed.correctCount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const q = questions[index];
  const isLast = index === questions.length - 1;
  const value: Selected = q.type === 'multiple_choice' ? choice : draft.trim() === '' ? null : draft.trim();
  const answered = result !== null;

  async function check() {
    if (value === null || busy || answered) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/attempts/${data.attemptId}/answers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId: q.id, selected: value }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '답안을 저장하지 못했습니다.');
        return;
      }
      const r = json as AnswerResult;
      setResult(r);
      if (r.isCorrect) setCorrectCount((c) => c + 1);
    } catch {
      setError('네트워크 오류가 발생했습니다. 다시 시도하세요.');
    } finally {
      setBusy(false);
    }
  }

  function next() {
    setIndex((i) => i + 1);
    setChoice(null);
    setDraft('');
    setResult(null);
    setError(null);
  }

  async function finish() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/attempts/${data.attemptId}/finish`, { method: 'POST' });
    if (!res.ok) {
      setBusy(false);
      setError('결과를 저장하지 못했습니다. 다시 시도하세요.');
      return;
    }
    router.push(`/attempts/${data.attemptId}`);
  }

  const choiceClass = (i: number) => {
    const base = 'flex w-full items-start gap-3 rounded-md border px-4 py-3 text-left text-sm transition disabled:cursor-default';
    if (result) {
      if (i === result.answer) return `${base} border-emerald-500 bg-emerald-50 text-emerald-900`;
      if (i === choice) return `${base} border-red-400 bg-red-50 text-red-900`;
      return `${base} border-slate-200 bg-white text-slate-500`;
    }
    return choice === i
      ? `${base} border-indigo-600 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-600`
      : `${base} border-slate-300 bg-white hover:border-indigo-400 hover:bg-indigo-50`;
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <span>
          {data.exam.name} · {wrong ? '오답 다시 풀기' : '연습 모드'}
        </span>
        <span className="tabular-nums" data-testid="progress">
          {index + 1} / {questions.length} · 정답 {correctCount}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <div className="h-full bg-indigo-600 transition-all" style={{ width: `${((index + (answered ? 1 : 0)) / questions.length) * 100}%` }} />
      </div>

      <article className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-sm" data-question-id={q.id}>
        <header className="flex flex-wrap gap-2 text-xs">
          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{q.subject}</span>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">난이도 {q.difficulty}</span>
        </header>
        <h1 data-testid="question-text" className="whitespace-pre-line text-lg font-semibold leading-relaxed">
          {q.question}
        </h1>
        {q.source === 'shared' && (
          <div className="-mt-3 flex justify-end">
            <ReportDialog questionId={q.id} />
          </div>
        )}

        {q.type === 'multiple_choice' ? (
          <div role="group" aria-label="보기" className="grid gap-2">
            {q.choices.map((text, i) => (
              <button
                key={i}
                type="button"
                data-testid={`choice-${i}`}
                aria-pressed={choice === i}
                disabled={answered || busy}
                onClick={() => setChoice(i)}
                className={choiceClass(i)}
              >
                <span className="font-semibold tabular-nums">{i + 1}</span>
                <span>{text}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor="short-answer" className="block text-sm font-medium text-slate-700">
              답 입력
            </label>
            <input
              id="short-answer"
              data-testid="short-answer-input"
              value={draft}
              disabled={answered || busy}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !answered) void check();
              }}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:bg-slate-100"
            />
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        {result && (
          <section aria-label="채점 결과" className="space-y-3 rounded-md bg-slate-50 p-4">
            <p
              data-testid="result-badge"
              className={`inline-block rounded px-3 py-1 text-sm font-bold ${
                result.isCorrect ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
              }`}
            >
              {result.isCorrect ? '정답' : '오답'}
            </p>
            {!result.isCorrect && (
              <p className="text-sm text-slate-700">
                내 답: <span data-testid="my-answer">{answerLabel(q, value)}</span>
              </p>
            )}
            <p className="text-sm text-slate-700">
              정답: <span data-testid="correct-answer" className="font-semibold">{answerLabel(q, result.answer)}</span>
            </p>
            <div>
              <h2 className="text-sm font-semibold text-slate-700">해설</h2>
              <p data-testid="explanation" className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                {result.explanation || '등록된 해설이 없습니다.'}
              </p>
            </div>
          </section>
        )}
      </article>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/exams/${examId}`} className="text-sm text-slate-600 hover:underline">
          그만두고 대시보드로
        </Link>
        {!answered ? (
          <button
            type="button"
            data-testid="check-answer"
            onClick={() => void check()}
            disabled={value === null || busy}
            className="rounded-md bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            확인
          </button>
        ) : isLast ? (
          <button
            type="button"
            data-testid="finish-practice"
            onClick={() => void finish()}
            disabled={busy}
            className="rounded-md bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            결과 보기
          </button>
        ) : (
          <button
            type="button"
            data-testid="next-question"
            onClick={next}
            className="rounded-md bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            다음 문제
          </button>
        )}
      </div>
    </div>
  );
}
