import type { RegStatus } from './schema';

/** The dates a registration status is computed from (YYYY-MM-DD or null). */
export interface SessionDates {
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  examEnd: string | null;
}

/**
 * Registration status on `today` (a Seoul date, see todayInSeoul). The exam is over once its last day
 * (exam_end, or exam_start when there is no end date) has passed, whatever the registration dates say.
 */
export function registrationStatus(s: SessionDates, today: string): RegStatus {
  const lastDay = s.examEnd ?? s.examStart;
  if (lastDay < today) return 'ended';
  if (!s.regStart || !s.regEnd) return 'unknown';
  if (today < s.regStart) return 'upcoming';
  if (today <= s.regEnd) return 'open';
  return 'closed';
}
