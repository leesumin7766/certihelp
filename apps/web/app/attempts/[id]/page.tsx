import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAttempt, getAttemptQuestions, getAttemptResult, getExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { answerLabel, formatDateTime, MODE_LABEL } from '@/lib/format';
import { failureReasons, ruleText, verdictOf } from '@/lib/pass-view';
import { parseId } from '@/lib/http';
import type { Selected } from '@/lib/types';
import { requireUser } from '@/lib/session';
import { ReportDialog } from '@/app/_components/report-dialog';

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
  const result = (await getAttemptResult(db, userId, attemptId))!;

  const answerByQuestion = new Map(attempt.answers.map((a) => [a.questionId, a]));
  const items = (await getAttemptQuestions(db, userId, attemptId)).map((q, i) => {
    const row = answerByQuestion.get(q.id);
    const selected: Selected = row?.selected ?? null;
    const status: Status = selected === null ? 'unanswered' : row!.isCorrect ? 'correct' : 'wrong';
    return { q, i, selected, status };
  });

  const finished = attempt.finishedAt !== null && attempt.score !== null;
  const judgement = result.judgement;
  const verdict = judgement && finished ? verdictOf(judgement, result.rule) : null;
  const reasons = judgement && finished ? failureReasons(judgement, result.rule) : [];
  // The subject table is shown when the rule has a 과락 line; under the plain rule the overall score is the whole story.
  const showSubjects = result.rule.perSubjectMin !== null && result.subjects.length > 0;
  const perSubjectMin = result.rule.perSubjectMin;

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
              {attempt.total}문항
            </p>
            {verdict && (
              <span
                data-testid="pass-badge"
                data-tone={verdict.tone}
                className={`rounded-full px-4 py-1.5 text-sm font-bold ${
                  verdict.tone === 'pass' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                }`}
              >
                {verdict.label}
              </span>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-600">
            {attempt.abandoned ? '중단된 응시입니다. 점수는 집계되지 않았습니다.' : '아직 제출되지 않은 응시입니다.'}
          </p>
        )}
        {finished && (
          <p data-testid="rule-text" className="mt-4 text-sm text-slate-700">
            {ruleText(result.rule)}
          </p>
        )}
        {reasons.map((line) => (
          <p key={line} data-testid="fail-reason" className="mt-2 rounded-md bg-rose-50 px-3 py-2 text-sm font-medium text-rose-900">
            {line}
          </p>
        ))}
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <Link href={`/exams/${exam.id}/wrong`} className="rounded-md border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
            오답노트
          </Link>
          <Link href={`/exams/${exam.id}`} className="rounded-md border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
            대시보드
          </Link>
        </div>
      </section>

      {finished && showSubjects && (
        <section aria-labelledby="subjects-heading" className="space-y-3">
          <h2 id="subjects-heading" className="text-lg font-semibold">
            과목별 점수
          </h2>
          <p className="text-sm text-slate-600">
            막대 안의 세로선은 과목당 최저 점수({perSubjectMin}점)입니다. 이 선에 못 미친 과목은 과락입니다.
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table data-testid="subject-table" className="w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">과목</th>
                  <th scope="col" className="whitespace-nowrap px-3 py-2 text-right font-medium">맞힌/문항</th>
                  <th scope="col" className="w-1/2 whitespace-nowrap px-3 py-2 font-medium">점수</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.subjects.map((s) => {
                  const failed = judgement?.failedSubjects.includes(s.subject) ?? false;
                  return (
                    <tr
                      key={s.subject}
                      data-testid="subject-row"
                      data-status={failed ? 'fail' : 'pass'}
                      className={failed ? 'bg-rose-50' : ''}
                    >
                      <th scope="row" className={`whitespace-nowrap px-3 py-3 text-left font-medium ${failed ? 'text-rose-900' : ''}`}>
                        <span className="block">{s.subject}</span>
                        {failed ? (
                          <span className="mt-1 inline-block rounded bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">과락</span>
                        ) : (
                          <span className="mt-1 inline-block rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                            통과
                          </span>
                        )}
                      </th>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {s.correct} / {s.total}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex min-w-[6rem] items-center gap-2">
                          <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                            <div
                              className={`h-full rounded-full ${failed ? 'bg-rose-500' : 'bg-emerald-500'}`}
                              style={{ width: `${s.score}%` }}
                            />
                            <div className="absolute inset-y-0 w-0.5 bg-slate-800" style={{ left: `${perSubjectMin}%` }} />
                          </div>
                          <span data-testid="subject-score" className="w-12 shrink-0 text-right font-semibold tabular-nums">
                            {s.score}점
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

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
              {q.source === 'shared' && (
                <div className="mt-3 flex justify-end">
                  <ReportDialog questionId={q.id} />
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
