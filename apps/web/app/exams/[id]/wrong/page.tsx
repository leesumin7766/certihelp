import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getExam, getWrongAnswers } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { answerLabel } from '@/lib/format';
import { parseId } from '@/lib/http';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function WrongNotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const userId = user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  if (!exam || examId === null) notFound();

  const wrong = await getWrongAnswers(db, userId, examId, Number.MAX_SAFE_INTEGER);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">
          <Link href={`/exams/${examId}`} className="hover:underline">
            {exam.name}
          </Link>{' '}
          / 오답노트
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">
            오답노트 <span className="text-lg font-normal text-slate-600">({wrong.length}문항)</span>
          </h1>
          {wrong.length > 0 && (
            <Link
              href={`/exams/${examId}/solve?mode=practice&wrong=1`}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              오답 다시 풀기
            </Link>
          )}
        </div>
        <p className="mt-2 text-sm text-slate-600">가장 최근 답이 틀린 문제만 모았습니다. 다시 맞히면 목록에서 빠집니다.</p>
      </div>

      {wrong.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
          오답이 없습니다. 연습이나 모의고사를 풀면 틀린 문제가 여기에 쌓입니다.
        </p>
      ) : (
        <ul className="space-y-4">
          {wrong.map((w) => (
            <li key={w.question.id} data-testid="wrong-item" data-question-id={w.question.id} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs text-slate-500">{w.question.subject}</p>
              <p className="mt-1 whitespace-pre-line font-medium">{w.question.question}</p>
              <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-[5rem_1fr]">
                <dt className="text-slate-500">내 답</dt>
                <dd className="text-red-700">{answerLabel(w.question, w.lastSelected)}</dd>
                <dt className="text-slate-500">정답</dt>
                <dd className="font-semibold text-emerald-800">{answerLabel(w.question, w.question.answer)}</dd>
              </dl>
              <p className="mt-3 whitespace-pre-line rounded-md bg-slate-50 p-3 text-sm text-slate-800">
                {w.question.explanation || '등록된 해설이 없습니다.'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
