import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAttempt, getAttemptQuestions, getExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { answerLabel, formatDateTime, MODE_LABEL } from '@/lib/format';
import { parseId } from '@/lib/http';
import type { Selected } from '@/lib/types';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Status = 'correct' | 'wrong' | 'unanswered';

const BADGE: Record<Status, { label: string; cls: string }> = {
  correct: { label: '정답', cls: 'bg-emerald-600 text-white' },
  wrong: { label: '오답', cls: 'bg-red-600 text-white' },
  unanswered: { label: '미응답', cls: 'bg-slate-500 text-white' },
};

export default async function AttemptResultPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const userId = user.id;
  const attemptId = parseId((await params).id);
  const db = await getDb();
  const attempt = attemptId === null ? null : await getAttempt(db, userId, attemptId);
  if (!attempt || attemptId === null) notFound();
  const exam = await getExam(db, userId, attempt.examId);
  if (!exam) notFound();

  const answerByQuestion = new Map(attempt.answers.map((a) => [a.questionId, a]));
  const items = (await getAttemptQuestions(db, userId, attemptId)).map((q, i) => {
    const row = answerByQuestion.get(q.id);
    const selected: Selected = row?.selected ?? null;
    const status: Status = selected === null ? 'unanswered' : row!.isCorrect ? 'correct' : 'wrong';
    return { q, i, selected, status };
  });

  const finished = attempt.finishedAt !== null && attempt.score !== null;
  const passed = finished && attempt.score! >= exam.passScore;

  return (
    <div className="space-y-8">
      <section aria-labelledby="result-heading" className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-slate-500">
          <Link href={`/exams/${exam.id}`} className="hover:underline">
            {exam.name}
          </Link>{' '}
          · {MODE_LABEL[attempt.mode]} · {formatDateTime(attempt.startedAt)}
        </p>
        <h1 id="result-heading" className="mt-1 text-2xl font-bold">
          채점 결과
        </h1>
        {finished ? (
          <div className="mt-4 flex flex-wrap items-center gap-6">
            <p className="flex items-baseline gap-1">
              <span data-testid="score" className="text-5xl font-extrabold tabular-nums">
                {attempt.score}
              </span>
              <span className="text-lg text-slate-600">점</span>
            </p>
            <p className="text-sm text-slate-600">
              정답 <span data-testid="correct-count" className="font-semibold text-slate-900">{attempt.correct}</span> /{' '}
              {attempt.total}문항 · 합격 기준 {exam.passScore}점
            </p>
            <span
              data-testid="pass-badge"
              className={`rounded-full px-4 py-1.5 text-sm font-bold ${passed ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}
            >
              {passed ? '합격' : '불합격'}
            </span>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-600">
            {attempt.abandoned ? '중단된 응시입니다. 점수는 집계되지 않았습니다.' : '아직 제출되지 않은 응시입니다.'}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <Link href={`/exams/${exam.id}/wrong`} className="rounded-md border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
            오답노트
          </Link>
          <Link href={`/exams/${exam.id}`} className="rounded-md border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
            대시보드
          </Link>
        </div>
      </section>

      <section aria-labelledby="items-heading" className="space-y-4">
        <h2 id="items-heading" className="text-lg font-semibold">
          문항별 결과
        </h2>
        <ol className="space-y-4">
          {items.map(({ q, i, selected, status }) => (
            <li key={q.id} data-testid="result-item" data-question-id={q.id} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-900">문항 {i + 1}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5">{q.subject}</span>
                <span
                  data-testid="result-badge"
                  data-status={status}
                  className={`rounded px-2 py-0.5 font-bold ${BADGE[status].cls}`}
                >
                  {BADGE[status].label}
                </span>
              </div>
              <p className="mt-3 whitespace-pre-line font-medium">{q.question}</p>

              {q.type === 'multiple_choice' ? (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {q.choices.map((text, ci) => {
                    const isAnswer = ci === q.answer;
                    const isMine = ci === selected;
                    const tone = isAnswer
                      ? 'border-emerald-500 bg-emerald-50'
                      : isMine
                        ? 'border-red-400 bg-red-50'
                        : 'border-slate-200';
                    return (
                      <li key={ci} className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 ${tone}`}>
                        <span className="font-semibold tabular-nums">{ci + 1}.</span>
                        <span>{text}</span>
                        {isMine && <span className="ml-auto rounded bg-slate-800 px-1.5 py-0.5 text-xs text-white">내 답</span>}
                        {isAnswer && <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-xs text-white">정답</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex gap-2">
                    <dt className="w-16 text-slate-500">내 답</dt>
                    <dd data-testid="my-answer">{answerLabel(q, selected)}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 text-slate-500">정답</dt>
                    <dd className="font-semibold text-emerald-800">{String(q.answer)}</dd>
                  </div>
                </dl>
              )}

              <div className="mt-4 rounded-md bg-slate-50 p-3 text-sm">
                <span className="font-semibold text-slate-700">해설 </span>
                <span data-testid="explanation" className="whitespace-pre-line text-slate-800">
                  {q.explanation || '등록된 해설이 없습니다.'}
                </span>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
