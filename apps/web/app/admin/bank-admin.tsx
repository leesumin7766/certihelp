'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readApiError } from '@/lib/client-api';
import { QuestionEditor, type PreviewQuestion } from '../exams/[id]/question-manage';

export interface BankRow extends PreviewQuestion {
  status: 'draft' | 'published' | 'hidden';
  /** Who published it and when (formatted), or null while it was never published. */
  reviewedBy: string | null;
  reviewedAt: string | null;
  openReports: number;
  certId: number | null;
}

const STATUS_LABEL = { draft: '초안', published: '공개', hidden: '숨김' } as const;
const STATUS_TONE = {
  draft: 'bg-slate-200 text-slate-800',
  published: 'bg-emerald-600 text-white',
  hidden: 'bg-amber-200 text-amber-900',
} as const;
const button = 'rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50';

/** Admin bank table: multi-select with publish / hide / back to draft, per-row preview, inline edit and delete. */
export function BankTable({ rows }: { rows: BankRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function setStatus(ids: number[], status: 'draft' | 'published' | 'hidden') {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await fetch('/api/admin/bank/status', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids, status }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(await readApiError(res, '상태를 바꾸지 못했습니다.'));
      return;
    }
    const json = (await res.json()) as { changed: number };
    setMessage(`${json.changed}개 문제를 "${STATUS_LABEL[status]}" 상태로 바꿨습니다.`);
    setSelected(new Set());
    router.refresh();
  }

  async function remove(id: number) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/admin/bank/${id}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.ok) {
      setError(await readApiError(res, '삭제하지 못했습니다.'));
      return;
    }
    const json = (await res.json()) as { result: 'deleted' | 'hidden' };
    setMessage(json.result === 'deleted' ? '문제를 삭제했습니다.' : '응시 기록이 있어 삭제 대신 숨김 처리했습니다.');
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="bank-toolbar">
        <span className="text-slate-600">선택 {selected.size}개</span>
        <button type="button" disabled={busy || selected.size === 0} onClick={() => void setStatus([...selected], 'published')} data-testid="bank-publish" className={`${button} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}>
          공개
        </button>
        <button type="button" disabled={busy || selected.size === 0} onClick={() => void setStatus([...selected], 'hidden')} data-testid="bank-hide" className={`${button} border-amber-500 bg-white text-amber-800 hover:bg-amber-50`}>
          숨기기
        </button>
        <button type="button" disabled={busy || selected.size === 0} onClick={() => void setStatus([...selected], 'draft')} className={`${button} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
          초안으로
        </button>
        {message && (
          <span role="status" data-testid="bank-message" className="text-emerald-800">
            {message}
          </span>
        )}
        {error && (
          <span role="alert" className="text-red-600">
            {error}
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
          조건에 맞는 공용 문제가 없습니다. 위에서 기본 문제 세트를 가져오거나 필터를 바꿔 보세요.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm" data-testid="bank-table">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="w-10 px-3 py-2"><span className="sr-only">선택</span></th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">번호</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">과목</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">문제</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">상태</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">검수</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">신고</th>
                <th scope="col" className="px-3 py-2 text-right font-medium"><span className="sr-only">작업</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} id={`bank-q-${r.id}`} data-testid="bank-row" data-question-id={r.id} className="align-top">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`문제 ${r.id} 선택`}
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </td>
                  <td className="px-3 py-2 tabular-nums text-slate-500">{r.id}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.subject}</td>
                  <td className="px-3 py-2">
                    <p className="line-clamp-2 text-slate-900">{r.question}</p>
                    {openId === r.id && (
                      <div className="mt-2 space-y-1 rounded-md bg-slate-50 p-3 text-xs text-slate-700" data-testid="bank-preview">
                        {r.type === 'multiple_choice' ? (
                          <ol className="list-decimal pl-5">
                            {r.choices.map((c, i) => (
                              <li key={i} className={i === r.answer ? 'font-semibold text-emerald-800' : ''}>
                                {c}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p>
                            정답: <span className="font-semibold text-emerald-800">{String(r.answer)}</span>
                          </p>
                        )}
                        <p className="whitespace-pre-line">해설: {r.explanation || '없음'}</p>
                      </div>
                    )}
                    {editId === r.id && (
                      <div className="mt-2">
                        <QuestionEditor
                          question={r}
                          endpoint={`/api/admin/bank/${r.id}`}
                          onDone={() => {
                            setEditId(null);
                            setMessage('문제를 저장했습니다.');
                            router.refresh();
                          }}
                          onCancel={() => setEditId(null)}
                        />
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span data-testid="bank-status" data-status={r.status} className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[r.status]}`}>
                      {STATUS_LABEL[r.status]}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {r.reviewedAt ? (
                      <span data-testid="bank-reviewed">
                        {r.reviewedBy ?? '검수자 없음'}
                        <br />
                        {r.reviewedAt}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.openReports > 0 ? (
                      <span className="rounded bg-red-600 px-1.5 py-0.5 font-semibold text-white">{r.openReports}건</span>
                    ) : (
                      <span className="text-slate-400">없음</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button type="button" onClick={() => setOpenId(openId === r.id ? null : r.id)} className={`${button} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
                        {openId === r.id ? '접기' : '미리보기'}
                      </button>
                      <button type="button" onClick={() => setEditId(editId === r.id ? null : r.id)} className={`${button} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
                        수정
                      </button>
                      <button type="button" disabled={busy} onClick={() => void remove(r.id)} className={`${button} border-red-300 bg-white text-red-700 hover:bg-red-50`}>
                        삭제
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
