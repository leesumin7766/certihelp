'use client';

import { LogOut } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import { FOCUS_RING } from './_components/ui';

export function SignOutButton() {
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[14px] font-medium whitespace-nowrap text-slate-600 hover:bg-slate-100 hover:text-slate-900 ${FOCUS_RING} w-full justify-start md:w-auto`}
      onClick={async () => {
        await authClient.signOut();
        // Full navigation for the same reason as sign-in (see auth-form.tsx).
        window.location.assign('/sign-in');
      }}
    >
      <LogOut aria-hidden="true" className="h-4 w-4" />
      로그아웃
    </button>
  );
}
