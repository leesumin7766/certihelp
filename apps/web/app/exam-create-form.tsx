'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

export function ExamCreateForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get('name') ?? ''),
      subjects: String(data.get('subjects') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      timeLimitMin: Number(data.get('timeLimitMin')),
      passScore: Number(data.get('passScore')),
    };
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/api/exams', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '시험을 등록하지 못했습니다.');
        return;
      }
      form.reset();
      router.refresh();
    } catch {
      setError('네트워크 오류로 등록하지 못했습니다.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h2 id="create-exam-heading" className="text-lg font-semibold">
        학습 공간 만들기
      </h2>
      <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
        <div>
          <label htmlFor="exam-name" className="block text-sm font-medium text-slate-700">
            학습 공간 이름
          </label>
          <input id="exam-name" name="name" required maxLength={100} placeholder="예: 정보처리기사 필기" className={inputClass} />
        </div>
        <div>
          <label htmlFor="exam-subjects" className="block text-sm font-medium text-slate-700">
            과목 (쉼표로 구분)
          </label>
          <input id="exam-subjects" name="subjects" placeholder="데이터베이스, 운영체제" className={inputClass} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="exam-time" className="block text-sm font-medium text-slate-700">
              제한시간(분)
            </label>
            <input id="exam-time" name="timeLimitMin" type="number" min={1} defaultValue={60} className={inputClass} />
          </div>
          <div>
            <label htmlFor="exam-pass" className="block text-sm font-medium text-slate-700">
              합격 점수
            </label>
            <input id="exam-pass" name="passScore" type="number" min={0} max={100} defaultValue={60} className={inputClass} />
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {pending ? '만드는 중...' : '학습 공간 만들기'}
        </button>
      </form>
    </section>
  );
}
