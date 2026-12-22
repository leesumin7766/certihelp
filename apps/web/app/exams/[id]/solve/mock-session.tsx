'use client';

import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useRef, useState } from 'react';
import { formatClock } from '@/lib/format';
import type { AttemptDetailResult, RecordedAnswer, Selected } from '@/lib/types';

interface Props {
  /** A fresh attempt (no answers yet) or an unfinished one being continued. */
  data: AttemptDetailResult;
  /** The real-format mock kind, shown in the header. */
  kind?: 'full' | 'quick';
}

/** Raw input per question: a choice index (multiple choice) or the typed text (short answer). */
type Raw = number | string;

/** Sent to the server form: trimmed text, null for an empty short answer, or the choice index. */
function normalize(raw: Raw | undefined): Selected | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t === '' ? null : t;
  }
  return raw;
}

/** Restores what was already answered when continuing an attempt. Cleared short answers (null) are unanswered. */
function seedFrom(answers: RecordedAnswer[]): { raw: Record<number, Raw>; saved: Record<number, Selected | undefined> } {
  const raw: Record<number, Raw> = {};
  const saved: Record<number, Selected | undefined> = {};
  for (const a of answers) {
    if (a.selected === null) continue;
    raw[a.questionId] = a.selected;
    saved[a.questionId] = a.selected; // already on the server: do not send again
  }
  return { raw, saved };
}

export function MockSession({ data, kind = 'full' }: Props) {
  const router = useRouter();
  const questions = data.questions;
  const total = questions.length;
  // Subjects in the order the plan gave them. Consecutive questions of one subject form a group in the number grid.
  const subjectOrder = [...new Set(questions.map((q) => q.subject))];
  const subjectIndexOf = (subject: string) => subjectOrder.indexOf(subject) + 1;
  const deadline = Date.parse(data.startedAt) + data.exam.timeLimitMin * 60_000;

  const [index, setIndex] = useState(0);
  const [, setVersion] = useState(0); // re-render trigger for the ref-backed answers
  const [now, setNow] = useState(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [seed] = useState(() => seedFrom(data.answers));
  const answersRef = useRef<Record<number, Raw>>(seed.raw);
  const savedRef = useRef<Record<number, Selected | undefined>>(seed.saved);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const submittedRef = useRef(false);

  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const current = questions[index];

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  function valueOf(qid: number): Selected | undefined {
    return normalize(answersRef.current[qid]);
  }

  function isAnswered(qid: number): boolean {
    const v = valueOf(qid);
    return v !== undefined && v !== null;
  }

  /** Saves a question's answer if it changed. Requests run one at a time, in order. */
  function persist(qid: number) {
    const value = valueOf(qid);
    if (value === undefined) return;
    if (value === null && savedRef.current[qid] === undefined) return;
    if (savedRef.current[qid] === value) return;
    savedRef.current[qid] = value;
    queueRef.current = queueRef.current.then(async () => {
      try {
        const res = await fetch(`/api/attempts/${data.attemptId}/answers`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ questionId: qid, selected: value }),
        });
        if (!res.ok) throw new Error(String((await res.json().catch(() => ({}))).error ?? res.status));
      } catch {
        savedRef.current[qid] = undefined; // allow a retry on the next navigation or submit
        setSaveError('답안을 저장하지 못했습니다. 연결을 확인하세요.');
      }
    });
  }

  function setRaw(qid: number, raw: Raw) {
    answersRef.current[qid] = raw;
    setVersion((v) => v + 1);
  }

  function selectChoice(qid: number, i: number) {
    setRaw(qid, i);
    persist(qid);
  }

  function goTo(i: number) {
    if (current) persist(current.id);
    setIndex(Math.min(Math.max(i, 0), total - 1));
  }

  const unanswered = questions.filter((q) => !isAnswered(q.id)).length;

  async function submitExam() {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setConfirmOpen(false);
    setSubmitting(true);
    setSaveError(null);

    // Make sure every answer has reached the server before scoring.
    for (let attempt = 0; attempt < 2; attempt++) {
      questions.forEach((q) => persist(q.id));
      await queueRef.current;
      const allSaved = questions.every((q) => {
        const v = valueOf(q.id);
        return v === undefined || v === null || savedRef.current[q.id] === v;
      });
      if (allSaved) break;
    }
    const allSaved = questions.every((q) => {
      const v = valueOf(q.id);
      return v === undefined || v === null || savedRef.current[q.id] === v;
    });
    if (!allSaved) {
      submittedRef.current = false;
      setSubmitting(false);
      setSaveError('일부 답안을 저장하지 못해 제출하지 않았습니다. 다시 제출하세요.');
      return;
    }

    const res = await fetch(`/api/attempts/${data.attemptId}/finish`, { method: 'POST' });
    if (!res.ok) {
      submittedRef.current = false;
      setSubmitting(false);
      setSaveError('제출에 실패했습니다. 다시 시도하세요.');
      return;
    }
    router.push(`/attempts/${data.attemptId}`);
  }

  // Time is up: submit automatically with whatever has been answered.
  useEffect(() => {
    if (remaining === 0 && !submittedRef.current) void submitExam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining]);

  // Closing the tab or reloading mid-exam warns while time remains. Leaving through the header asks in the header itself.
  useEffect(() => {
    function warnBeforeLeaving(e: BeforeUnloadEvent) {
      if (submittedRef.current || Date.now() >= deadline) return;
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [deadline]);

  const timerWarn = remaining <= 300;
  const raw = current ? answersRef.current[current.id] : undefined;

  return (
    <div className="space-y-4">
      <header className="sticky top-14 z-10 md:top-16 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <p className="text-xs text-slate-500">{kind === 'quick' ? '빠른 모의고사' : '실전 모의고사'}</p>
          <h1 className="text-lg font-bold">{data.exam.name}</h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-xs text-slate-500">남은 시간</p>
            <p
              data-testid="timer"
              aria-live="off"
              className={`text-2xl font-bold tabular-nums ${timerWarn ? 'text-red-600' : 'text-slate-900'}`}
            >
              {formatClock(remaining)}
            </p>
          </div>
          <button
            type="button"
            data-testid="submit-exam"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            답안 제출
          </button>
        </div>
      </header>

      {saveError && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">
          {saveError}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_15rem]">
        <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-sm" aria-label="문항">
          {current && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                <span>
                  문항 <span className="font-semibold text-slate-900">{index + 1}</span> / {total}
                </span>
                <span data-testid="subject-label" className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  과목 {subjectIndexOf(current.subject)}/{subjectOrder.length} · {current.subject}
                </span>
              </div>
              <h2 data-testid="question-text" data-question-id={current.id} className="whitespace-pre-line text-lg font-semibold leading-relaxed">
                {current.question}
              </h2>

              {current.type === 'multiple_choice' ? (
                <div role="group" aria-label="보기" className="grid gap-2">
                  {current.choices.map((text, i) => {
                    const selected = raw === i;
                    return (
                      <button
                        key={i}
                        type="button"
                        data-testid={`choice-${i}`}
                        aria-pressed={selected}
                        onClick={() => selectChoice(current.id, i)}
                        className={`flex w-full items-start gap-3 rounded-md border px-4 py-3 text-left text-sm transition ${
                          selected
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-600'
                            : 'border-slate-300 bg-white hover:border-indigo-400 hover:bg-indigo-50'
                        }`}
                      >
                        <span className="font-semibold tabular-nums">{i + 1}</span>
                        <span>{text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="short-answer" className="block text-sm font-medium text-slate-700">
                    답 입력
                  </label>
                  <input
                    id="short-answer"
                    data-testid="short-answer-input"
                    value={typeof raw === 'string' ? raw : ''}
                    onChange={(e) => setRaw(current.id, e.target.value)}
                    onBlur={() => persist(current.id)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              data-testid="prev-question"
              onClick={() => goTo(index - 1)}
              disabled={index === 0}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
            >
              이전
            </button>
            <button
              type="button"
              data-testid="next-question"
              onClick={() => goTo(index + 1)}
              disabled={index >= total - 1}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
            >
              다음
            </button>
          </div>
        </section>

        <aside aria-label="문항 번호판" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <p className="mb-3 text-sm text-slate-600">
            답한 문항 {total - unanswered} / {total}
          </p>
          <div className="grid grid-cols-5 gap-2 md:grid-cols-4">
            {questions.map((q, i) => {
              const answered = isAnswered(q.id);
              const isCurrent = i === index;
              const startsGroup = i === 0 || questions[i - 1].subject !== q.subject;
              return (
                <Fragment key={q.id}>
                  {startsGroup && (
                    <p
                      data-testid="q-nav-subject"
                      className="col-span-full -mb-1 mt-1 truncate text-[11px] font-medium text-slate-500 first:mt-0"
                    >
                      {subjectIndexOf(q.subject)}. {q.subject}
                    </p>
                  )}
                  <button
                    type="button"
                    data-testid={`q-nav-${i + 1}`}
                    aria-label={`${i + 1}번 문항${answered ? ' (답변함)' : ' (미응답)'}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => goTo(i)}
                    className={`h-10 rounded-md text-sm font-semibold tabular-nums transition ${
                      answered
                        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    } ${isCurrent ? 'ring-2 ring-offset-2 ring-indigo-500' : ''}`}
                  >
                    {i + 1}
                  </button>
                </Fragment>
              );
            })}
          </div>
        </aside>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            data-testid="confirm-dialog"
            className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl"
          >
            <h2 id="confirm-title" className="text-lg font-semibold">
              답안을 제출할까요?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              미응답 <strong data-testid="unanswered-count" className="text-slate-900">{unanswered}</strong>문항이 있습니다.
              제출하면 답을 바꿀 수 없습니다.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                data-testid="cancel-submit"
                onClick={() => setConfirmOpen(false)}
                autoFocus
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50"
              >
                계속 풀기
              </button>
              <button
                type="button"
                data-testid="confirm-submit"
                onClick={() => void submitExam()}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                제출
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
