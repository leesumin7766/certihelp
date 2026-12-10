'use client';

import { authClient } from '@/lib/auth-client';

export function SignOutButton() {
  return (
    <button
      type="button"
      className="text-sm text-slate-600 hover:text-slate-900"
      onClick={async () => {
        await authClient.signOut();
        // Full navigation for the same reason as sign-in (see auth-form.tsx).
        window.location.assign('/sign-in');
      }}
    >
      로그아웃
    </button>
  );
}
