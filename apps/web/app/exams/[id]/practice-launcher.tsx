'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * 연습 start: pick 전체, one subject, or 취약 과목 (the subject with the lowest correct rate, computed by the server
 * from the study space's answers). Sends the user to the solve page with the choice in the URL.
 */
export function PracticeLauncher({
  examId,
  subjects,
  weakSubject,
  dailyDone = false,
}: {
  examId: number;
  subjects: string[];
  /** The 취약 과목 the server found, or null when no subject has enough answers yet (then 취약 uses all subjects). */
  weakSubject: string | null;
  /** Today's practice set is already finished (the option says so). */
  dailyDone?: boolean;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState('');

  function start() {
    const base = `/exams/${examId}/solve?mode=practice`;
    if (choice === '') router.push(base);
    else if (choice === '__daily') router.push(`${base}&set=daily`);
    else if (choice === '__weak') router.push(`${base}&focus=weak`);
    else router.push(`${base}&subject=${encodeURIComponent(choice)}`);
  }

  return (
    <div className="space-y-2">
      <label htmlFor="practice-subject" className="block text-xs font-medium text-indigo-100">
        연습할 범위
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id="practice-subject"
          data-testid="practice-subject"
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-indigo-300 bg-white px-2 py-1.5 text-sm text-slate-900"
        >
          <option value="">전체 과목</option>
          <option value="__daily">{dailyDone ? '오늘의 연습 (오늘 완료 ✓)' : '오늘의 연습 (20문제 세트)'}</option>
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
          <option value="__weak">{weakSubject ? `취약 과목 (${weakSubject})` : '취약 과목 (기록이 쌓이면 자동 선택)'}</option>
        </select>
        <button
          type="button"
          data-testid="practice-start"
          onClick={start}
          className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
        >
          연습 시작
        </button>
      </div>
    </div>
  );
}
