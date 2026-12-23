import Link from 'next/link';
import {
  latestSyncRun,
  listAllExamSessions,
  listCertifications,
  listUsersWithStats,
  registrationStatus,
  todayInSeoul,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { qnetKeyConfigured } from '@/lib/qnet-client';
import { requireAdmin } from '@/lib/session';
import { UserTable, type AdminUserRow } from './user-table';
import { ScheduleAdmin, type AdminSession } from './schedule-admin';
import { QnetSyncPanel } from './qnet-sync-panel';
import { BankTab } from './bank-tab';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

/**
 * Admin area. Tabs: 사용자 (accounts; counts only, never another user's exam contents), 자격증·일정 (certification
 * catalog and exam sessions) and 문제은행 (the shared question bank and its reports).
 */
export default async function AdminPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const rawTab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab = rawTab === 'schedules' ? 'schedules' : rawTab === 'bank' ? 'bank' : 'users';

  const tabs = [
    { key: 'users', label: '사용자', href: '/admin' },
    { key: 'schedules', label: '자격증·일정', href: '/admin?tab=schedules' },
    { key: 'bank', label: '문제은행', href: '/admin?tab=bank' },
  ] as const;

  return (
    <div className="space-y-8">
      <h1 className="t-page text-slate-900">관리자</h1>

      <nav aria-label="관리 탭" className="flex gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'schedules' ? (
        <SchedulesTab />
      ) : tab === 'bank' ? (
        <BankTab adminId={me.id} sp={sp} />
      ) : (
        <UsersTab currentUserId={me.id} />
      )}
    </div>
  );
}

async function SchedulesTab() {
  const db = await getDb();
  const today = todayInSeoul();
  const certs = await listCertifications(db);
  const sessions = await listAllExamSessions(db);
  const adminSessions: AdminSession[] = sessions.map((s) => ({
    ...s,
    regStatus: registrationStatus(s, today),
  }));
  const run = await latestSyncRun(db);
  const lastRun = run && { startedAt: run.started_at, finishedAt: run.finished_at, ok: run.ok === 1, inserted: run.inserted, updated: run.updated, error: run.error };
  return (
    <>
      <QnetSyncPanel lastRun={lastRun} keyConfigured={qnetKeyConfigured()} />
      <ScheduleAdmin certs={certs} sessions={adminSessions} today={today} />
    </>
  );
}

async function UsersTab({ currentUserId }: { currentUserId: string }) {
  const users = await listUsersWithStats(await getDb());
  const rows: AdminUserRow[] = users.map((u) => ({ ...u, createdAt: formatDateTime(u.createdAt) }));
  const totals = {
    users: users.length,
    exams: users.reduce((sum, u) => sum + u.examCount, 0),
    questions: users.reduce((sum, u) => sum + u.questionCount, 0),
    attempts: users.reduce((sum, u) => sum + u.attemptCount, 0),
  };
  const cards: { key: keyof typeof totals; label: string }[] = [
    { key: 'users', label: '사용자 수' },
    { key: 'exams', label: '시험 수' },
    { key: 'questions', label: '문제 수' },
    { key: 'attempts', label: '응시 수' },
  ];

  return (
    <>
      <section aria-label="요약" className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {cards.map((card) => (
          <div key={card.key} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-600">{card.label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900" data-testid={`summary-${card.key}`}>
              {totals[card.key].toLocaleString('ko-KR')}
            </p>
          </div>
        ))}
      </section>

      <section aria-labelledby="users-heading" className="space-y-3">
        <h2 id="users-heading" className="text-lg font-semibold">
          사용자
        </h2>
        <UserTable users={rows} currentUserId={currentUserId} />
      </section>
    </>
  );
}
