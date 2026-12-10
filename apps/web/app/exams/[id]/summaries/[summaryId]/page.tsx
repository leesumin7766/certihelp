import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getExam, getSummary } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { parseId } from '@/lib/http';
import { PrintButton } from './print-button';
import { SummaryDeleteButton } from './summary-delete';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Params = { id: string; summaryId: string };

/** Loads the summary only if it belongs to the exam in the URL; anything else is a 404. */
async function loadSummary(userId: string, { id, summaryId }: Params) {
  const examId = parseId(id);
  const summaryNo = parseId(summaryId);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  const summary = summaryNo === null ? null : await getSummary(db, userId, summaryNo);
  if (!exam || !summary || examId === null || summary.examId !== examId) return null;
  return { exam, summary };
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const user = await requireUser();
  const found = await loadSummary(user.id, await params);
  return { title: found ? found.summary.title : 'CertiHelp' };
}

export default async function SummaryPage({ params }: { params: Promise<Params> }) {
  const user = await requireUser();
  const userId = user.id;
  const found = await loadSummary(userId, await params);
  if (!found) notFound();
  const { exam, summary } = found;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3" data-print-hide>
        <div>
          <p className="text-sm text-slate-500">
            <Link href={`/exams/${exam.id}`} className="hover:underline">
              {exam.name}
            </Link>{' '}
            /{' '}
            <Link href={`/exams/${exam.id}/summaries`} className="hover:underline">
              요약본
            </Link>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            작성일 <time dateTime={summary.createdAt}>{formatDateTime(summary.createdAt)}</time> · 인쇄 창에서 대상을
            &quot;PDF로 저장&quot;으로 선택하세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SummaryDeleteButton examId={exam.id} summaryId={summary.id} />
          <PrintButton title={summary.title} />
        </div>
      </div>

      <article
        data-testid="summary-article"
        className="prose prose-slate print-article max-w-none prose-code:before:content-none prose-code:after:content-none rounded-lg border border-slate-200 bg-white p-8 shadow-sm print:border-0 print:p-0 print:shadow-none"
      >
        <Markdown remarkPlugins={[remarkGfm]}>{summary.markdown}</Markdown>
      </article>
    </div>
  );
}
