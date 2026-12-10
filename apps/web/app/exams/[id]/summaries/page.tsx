import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getExam, listSummaries } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { parseId } from '@/lib/http';
import { SummaryForm } from './summary-form';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function SummariesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const userId = user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  if (!exam || examId === null) notFound();

  const summaries = await listSummaries(db, userId, examId);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">
          <Link href={`/exams/${examId}`} className="hover:underline">
            {exam.name}
          </Link>{' '}
          / 요약본
        </p>
        <h1 className="mt-1 text-2xl font-bold">요약본</h1>
        <p className="mt-2 text-sm text-slate-600">
          요약본을 열어 보고 &quot;PDF 다운로드&quot;로 인쇄용 PDF를 저장할 수 있습니다.
        </p>
      </div>
      {summaries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
          Claude에서 make_summary 프롬프트로 요약본을 만들면 여기에 표시됩니다.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {summaries.map((s) => (
            <li key={s.id} data-testid="summary-item">
              <Link
                href={`/exams/${examId}/summaries/${s.id}`}
                className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50"
              >
                <span className="font-medium text-indigo-700 hover:underline">{s.title}</span>
                <time dateTime={s.createdAt} className="text-slate-500">
                  {formatDateTime(s.createdAt)}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <SummaryForm examId={examId} />
    </div>
  );
}
