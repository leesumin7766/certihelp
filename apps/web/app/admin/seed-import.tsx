'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readApiError } from '@/lib/client-api';

export interface SeedSetView {
  cert: string;
  title: string;
  version: number;
  license: string;
  count: number;
  imported: number;
}

/** One default question set of the selected certification: imports it as drafts (already imported questions are skipped). */
export function SeedImport({ set }: { set: SeedSetView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    setError(null);
    const res = await fetch('/api/admin/bank/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seedCert: set.cert, version: set.version }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(await readApiError(res, '문제 세트를 가져오지 못했습니다.'));
      return;
    }
    const json = (await res.json()) as { inserted: number; skipped: number; rejected: unknown[] };
    setMessage(`${json.inserted}개를 초안으로 가져왔습니다 (이미 있던 ${json.skipped}개 건너뜀, 거절 ${json.rejected.length}개).`);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4" data-testid="seed-set">
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-slate-900">
          {set.title} <span className="font-normal text-slate-500">v{set.version}</span>
        </p>
        <p className="text-slate-600">
          문제 {set.count}개 · 가져옴 <span data-testid="seed-imported">{set.imported}</span>개 · 라이선스: {set.license}
        </p>
        {message && (
          <p role="status" className="mt-1 text-emerald-800">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-red-600">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        data-testid="seed-import"
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {busy ? '가져오는 중...' : '기본 문제 세트 가져오기'}
      </button>
    </div>
  );
}
