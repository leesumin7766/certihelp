'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readApiError } from '@/lib/client-api';

export interface ReportView {
  id: number;
  questionId: number;
  subject: string;
  question: string;
  reason: string;
  comment: string | null;
  createdAt: string;
  openOnQuestion: number;
  /** Where the question sits in the bank page (anchor). */
  bankHref: string;
}

/** Open question reports: go to the question in the bank, or resolve the report. */
export function ReportsAdmin({ reports }: { reports: ReportView[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(id: number) {
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/admin/reports/${id}`, { method: 'POST' });
    setBusyId(null);
    if (!res.ok) {
      setError(await readApiError(res, '신고를 해결하지 못했습니다.'));
      return;
    }
    router.refresh();
  }

  if (reports.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">열린 신고가 없습니다.</p>;
  }
  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white" data-testid="report-list">
        {reports.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm" data-testid="report-item">
            <div className="min-w-0 space-y-1">
              <p className="text-xs text-slate-500">
                {r.subject} · {r.createdAt} · 이 문제 열린 신고 {r.openOnQuestion}건
              </p>
              <p className="font-medium text-slate-900">{r.question}</p>
              <p className="text-slate-700">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{r.reason}</span>
                {r.comment && <span className="ml-2 whitespace-pre-line">{r.comment}</span>}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Link href={r.bankHref} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                수정하러 가기
              </Link>
              <button
                type="button"
                disabled={busyId === r.id}
                onClick={() => void resolve(r.id)}
                data-testid={`report-resolve-${r.id}`}
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                해결
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
