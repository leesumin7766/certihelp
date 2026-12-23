// Labels and text formatting for schedules and goals. No imports from @certihelp/core values: client components use this
// module, and importing core there would pull the database client into the browser bundle. Types only.
import type { GoalStatus, RegStatus, ScheduledSession, SessionStage } from '@certihelp/core';

export const REG_STATUS_LABEL: Record<RegStatus, string> = {
  open: '접수 중',
  upcoming: '접수 예정',
  closed: '접수 마감',
  ended: '시험 종료',
  unknown: '접수 일정 미정',
};

/** Badge colors per status. Kept as full class names so the Tailwind scanner sees them. */
export const REG_STATUS_BADGE: Record<RegStatus, string> = {
  open: 'bg-emerald-100 text-emerald-800',
  upcoming: 'bg-sky-100 text-sky-800',
  closed: 'bg-slate-200 text-slate-700',
  ended: 'bg-slate-100 text-slate-500',
  unknown: 'bg-amber-100 text-amber-800',
};

export const STAGE_LABEL: Record<SessionStage, string> = {
  written: '필기',
  practical: '실기',
  single: '',
};

export const GOAL_STATUS_ORDER: readonly GoalStatus[] = ['planned', 'applied', 'passed', 'failed'];

export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  planned: '준비 중',
  applied: '접수 완료',
  passed: '합격',
  failed: '불합격',
};

/** "2027년 1회 필기" (the stage is left out for single-stage exams). */
export function sessionLabel(s: Pick<ScheduledSession, 'year' | 'round' | 'stage'>): string {
  const stage = STAGE_LABEL[s.stage];
  return `${s.year}년 ${s.round}회${stage ? ` ${stage}` : ''}`;
}

/** "2027.01.20" from YYYY-MM-DD; "미정" when there is no date. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '미정';
  return iso.replaceAll('-', '.');
}

/** "2026.12.10 ~ 2026.12.25", or "접수 일정 미정" when the registration dates are unknown. */
export function registrationPeriod(s: Pick<ScheduledSession, 'regStart' | 'regEnd'>): string {
  if (!s.regStart || !s.regEnd) return '접수 일정 미정';
  return `${formatDate(s.regStart)} ~ ${formatDate(s.regEnd)}`;
}

/** Source name for the schedules shown from the official sync; null for manual entries (the link text says it). */
export function syncSourceName(source: string): string | null {
  return source === 'qnet' ? '큐넷(공공데이터포털)' : null;
}

/** "추가 접수 2026.09.10~09.11" for each extra registration window (추가 접수), or null when there are none. */
export function extraRegLabel(windows: { start: string; end: string }[]): string | null {
  if (windows.length === 0) return null;
  const parts = windows.map((w) => `${formatDate(w.start)}~${w.end.slice(5).replaceAll('-', '.')}`);
  return `추가 접수 ${parts.join(', ')}`;
}

/** The "이 시험 준비하기" link for a session: the prepare panel of its certification, with the session preselected. */
export function prepareHrefFor(s: { key: string; cert: { slug: string } }): string {
  return `/certs/${s.cert.slug}?session=${encodeURIComponent(s.key)}#prepare`;
}

/** Whether a link goes to the Q-Net schedule page (its button reads 큐넷 일정 확인). */
export function isQnetUrl(url: string | null | undefined): boolean {
  return !!url && /q-net\.or\.kr/.test(url);
}
