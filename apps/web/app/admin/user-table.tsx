'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  createdAt: string;
  examCount: number;
  questionCount: number;
  attemptCount: number;
  loginMethods: { email: boolean; google: boolean };
}

/** 로그인 방식 cell text: Google, 이메일 (email/password), or both. */
export function loginMethodLabel(methods: { email: boolean; google: boolean }): string {
  if (methods.email && methods.google) return 'Google + 이메일';
  if (methods.google) return 'Google';
  if (methods.email) return '이메일';
  return '-';
}

const ROLE_LABEL: Record<AdminUserRow['role'], string> = { user: '사용자', admin: '관리자' };
const ROLE_BADGE: Record<AdminUserRow['role'], string> = {
  user: 'bg-slate-100 text-slate-700',
  admin: 'bg-indigo-100 text-indigo-800',
};

/**
 * Account list with role and delete actions. The UI disables what the server would refuse (own account, last admin);
 * the route handlers check the same rules again.
 */
export function UserTable({ users, currentUserId }: { users: AdminUserRow[]; currentUserId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const adminCount = users.filter((u) => u.role === 'admin').length;

  /** True when the action on this row would be refused: own account, or the last admin. */
  function locked(user: AdminUserRow): boolean {
    return user.id === currentUserId || (user.role === 'admin' && adminCount <= 1);
  }

  /** Sends one action for a row, then refreshes the page data (or shows the server's Korean error). */
  async function send(user: AdminUserRow, request: Promise<Response>) {
    setBusyId(user.id);
    setError(null);
    const res = await request;
    setBusyId(null);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? '요청을 처리하지 못했습니다. 다시 시도하세요.');
      return;
    }
    router.refresh();
  }

  function changeRole(user: AdminUserRow) {
    const role = user.role === 'admin' ? 'user' : 'admin';
    return send(
      user,
      fetch(`/api/admin/users/${user.id}/role`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role }),
      }),
    );
  }

  function remove(user: AdminUserRow) {
    if (!window.confirm(`${user.email} 계정과 이 계정의 시험, 문제, 응시 기록을 모두 삭제합니다. 되돌릴 수 없습니다.`)) {
      return;
    }
    return send(user, fetch(`/api/admin/users/${user.id}`, { method: 'DELETE' }));
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-left text-sm" data-testid="admin-users-table">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="whitespace-nowrap px-4 py-2 font-medium">이메일</th>
              <th className="whitespace-nowrap px-4 py-2 font-medium">이름</th>
              <th className="whitespace-nowrap px-4 py-2 font-medium">역할</th>
              <th className="whitespace-nowrap px-4 py-2 font-medium">로그인 방식</th>
              <th className="whitespace-nowrap px-4 py-2 font-medium">가입일</th>
              <th className="whitespace-nowrap px-4 py-2 text-right font-medium">시험</th>
              <th className="whitespace-nowrap px-4 py-2 text-right font-medium">문제</th>
              <th className="whitespace-nowrap px-4 py-2 text-right font-medium">응시</th>
              <th className="whitespace-nowrap px-4 py-2 font-medium">작업</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((user) => {
              const isLocked = locked(user);
              const busy = busyId === user.id;
              return (
                <tr key={user.id} data-testid="user-row" data-email={user.email} data-id={user.id}>
                  <td className="px-4 py-2">
                    <span className="block max-w-[14rem] truncate sm:max-w-[20rem]" title={user.email} data-testid="user-email">
                      {user.email}
                    </span>
                    {user.id === currentUserId && <span className="text-xs text-slate-500">(나)</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{user.name}</td>
                  <td className="whitespace-nowrap px-4 py-2" data-testid="user-role-cell">
                    <span
                      className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_BADGE[user.role]}`}
                      data-testid="user-role"
                    >
                      {ROLE_LABEL[user.role]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2" data-testid="user-login-methods">
                    {loginMethodLabel(user.loginMethods)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{user.createdAt}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{user.examCount}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{user.questionCount}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{user.attemptCount}</td>
                  <td className="space-x-2 px-4 py-2 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={isLocked || busy}
                      onClick={() => void changeRole(user)}
                      className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      역할 변경
                    </button>
                    <button
                      type="button"
                      disabled={isLocked || busy}
                      onClick={() => void remove(user)}
                      className="rounded-md border border-red-300 px-3 py-1 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      삭제
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
