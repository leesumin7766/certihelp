import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getExam, listSummaries } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { parseId } from '@/lib/http';

export const dynamic = 'force-dynamic';

export default async function SummariesPage({ params }: { params: Promise<{ id: string }> }) {
  const examId = parseId((await params).id);
  const db = getDb();
  const exam = examId === null ? null : getExam(db, examId);
  if (!exam || examId === null) notFound();

  const summaries = listSummaries(db, examId);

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
          보기와 PDF 다운로드는 3단계에서 제공됩니다. 지금은 목록만 표시합니다.
        </p>
      </div>
      {summaries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
          저장된 요약본이 없습니다. Claude에 요약본 생성을 요청하면 여기에 나타납니다.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {summaries.map((s) => (
            <li key={s.id} data-testid="summary-item" className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="font-medium text-slate-900">{s.title}</span>
              <time dateTime={s.createdAt} className="text-slate-500">
                {formatDateTime(s.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
