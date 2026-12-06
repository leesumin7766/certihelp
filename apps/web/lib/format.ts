import type { Mode, Selected } from './types';

export const MODE_LABEL: Record<Mode, string> = { practice: '연습', mock: '모의고사' };

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatPercent(rate: number | null): string {
  return rate === null ? '-' : `${Math.round(rate * 100)}%`;
}

/** Human-readable answer: choice text for multiple choice, the string itself for short answer. */
export function answerLabel(
  q: { type: 'multiple_choice' | 'short_answer'; choices: string[] },
  value: Selected | undefined,
): string {
  if (value === null || value === undefined || value === '') return '미응답';
  if (q.type === 'multiple_choice') {
    const idx = Number(value);
    const text = q.choices[idx];
    return text === undefined ? String(value) : `${idx + 1}. ${text}`;
  }
  return String(value);
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
