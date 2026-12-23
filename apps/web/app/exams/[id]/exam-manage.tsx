'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { readApiError } from '@/lib/client-api';

export interface ExamSettings {
  id: number;
  name: string;
  subjects: string[];
  timeLimitMin: number;
  passScore: number;
}

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';
const buttonClass = 'rounded-md border px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50';

/** Owner-only exam settings: inline edit form and a delete dialog that needs the exam name typed in. */
export function ExamManage({ exam }: { exam: ExamSettings }) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'delete'>('idle');
  return (
    <div className="space-y-3" data-testid="exam-manage">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="exam-edit-toggle"
          aria-expanded={mode === 'edit'}
          onClick={() => setMode(mode === 'edit' ? 'idle' : 'edit')}
          className={`${buttonClass} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
        >
          학습 공간 수정
        </button>
        <button
          type="button"
          data-testid="exam-delete-toggle"
          aria-expanded={mode === 'delete'}
          onClick={() => setMode(mode === 'delete' ? 'idle' : 'delete')}
          className={`${buttonClass} border-red-300 bg-white text-red-700 hover:bg-red-50`}
        >
          학습 공간 삭제
        </button>
      </div>
      {mode === 'edit' && <ExamEditForm exam={exam} onDone={() => setMode('idle')} />}
      {mode === 'delete' && <ExamDeletePanel exam={exam} onCancel={() => setMode('idle')} />}
    </div>
  );
}

function ExamEditForm({ exam, onDone }: { exam: ExamSettings; onDone: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError(null);
    setPending(true);
    const res = await fetch(`/api/exams/${exam.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: String(data.get('name') ?? ''),
        subjects: String(data.get('subjects') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
        timeLimitMin: Number(data.get('timeLimitMin')),
        passScore: Number(data.get('passScore')),
      }),
    });
    setPending(false);
    if (!res.ok) {
      setError(await readApiError(res, '학습 공간을 수정하지 못했습니다.'));
      return;
    }
    onDone();
    router.refresh();
  }

  return (
    <form
      data-testid="exam-edit-form"
      onSubmit={onSubmit}
      className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2"
    >
      <div className="sm:col-span-2">
        <label htmlFor="exam-edit-name" className="block text-sm font-medium text-slate-700">
          학습 공간 이름
        </label>
        <input id="exam-edit-name" name="name" required maxLength={100} defaultValue={exam.name} className={inputClass} data-testid="exam-edit-name" />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor="exam-edit-subjects" className="block text-sm font-medium text-slate-700">
          과목 (쉼표로 구분)
        </label>
        <input
          id="exam-edit-subjects"
          name="subjects"
          defaultValue={exam.subjects.join(', ')}
          className={inputClass}
          data-testid="exam-edit-subjects"
        />
      </div>
      <div>
        <label htmlFor="exam-edit-time" className="block text-sm font-medium text-slate-700">
          제한시간(분)
        </label>
        <input
          id="exam-edit-time"
          name="timeLimitMin"
          type="number"
          min={1}
          required
          defaultValue={exam.timeLimitMin}
          className={inputClass}
          data-testid="exam-edit-time"
        />
      </div>
      <div>
        <label htmlFor="exam-edit-pass" className="block text-sm font-medium text-slate-700">
          합격 점수
        </label>
        <input
          id="exam-edit-pass"
          name="passScore"
          type="number"
          min={0}
          max={100}
          required
          defaultValue={exam.passScore}
          className={inputClass}
          data-testid="exam-edit-pass"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 sm:col-span-2" data-testid="exam-edit-error">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          data-testid="exam-edit-save"
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {pending ? '저장 중...' : '저장'}
        </button>
        <button type="button" onClick={onDone} className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">
          취소
        </button>
      </div>
    </form>
  );
}

function ExamDeletePanel({ exam, onCancel }: { exam: ExamSettings; onCancel: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim() === exam.name;

  async function onDelete() {
    setError(null);
    setPending(true);
    const res = await fetch(`/api/exams/${exam.id}`, { method: 'DELETE' });
    if (!res.ok) {
      setPending(false);
      setError(await readApiError(res, '학습 공간을 삭제하지 못했습니다.'));
      return;
    }
    router.push('/study');
    router.refresh();
  }

  return (
    <div
      role="dialog"
      aria-labelledby="exam-delete-title"
      data-testid="exam-delete-dialog"
      className="space-y-4 rounded-lg border border-red-300 bg-red-50 p-5"
    >
      <h2 id="exam-delete-title" className="font-semibold text-red-800">
        학습 공간을 삭제합니다
      </h2>
      <p className="text-sm text-red-800">
        자료, 내가 추가한 문제, 응시 기록, 요약본이 모두 삭제되며 (공용 문제는 남습니다) 되돌릴 수 없습니다. 계속하려면 학습 공간 이름 <strong>{exam.name}</strong>을(를) 그대로 입력하세요.
      </p>
      <div>
        <label htmlFor="exam-delete-confirm" className="block text-sm font-medium text-slate-700">
          학습 공간 이름 입력
        </label>
        <input
          id="exam-delete-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          className={inputClass}
          data-testid="exam-delete-confirm-input"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600" data-testid="exam-delete-error">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!matches || pending}
          onClick={() => void onDelete()}
          data-testid="exam-delete-confirm"
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {pending ? '삭제 중...' : '영구 삭제'}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50">
          취소
        </button>
      </div>
    </div>
  );
}
