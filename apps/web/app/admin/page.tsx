import { listUsersWithStats } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { UserTable, type AdminUserRow } from './user-table';

export const dynamic = 'force-dynamic';

/** Admin area: totals and the account list. Shows counts only, never another user's exam contents. */
export default async function AdminPage() {
  const me = await requireAdmin();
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
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">관리자</h1>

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
        <UserTable users={rows} currentUserId={me.id} />
      </section>
    </div>
  );
}
