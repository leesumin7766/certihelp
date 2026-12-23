import { ensureCalendarToken, getLoginMethods } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { isGoogleConfigured } from '@/lib/google';
import { publicOriginFrom } from '@/lib/origin';
import { requireUser } from '@/lib/session';
import { AccountSection } from './account-section';
import { CalendarSection } from './calendar-section';
import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: '설정 · CertiHelp' };

export default async function SettingsPage() {
  const user = await requireUser();
  const db = await getDb();
  const methods = await getLoginMethods(db, user.id);
  const calendarToken = await ensureCalendarToken(db, user.id);
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="t-page text-slate-900">설정</h1>
        <p className="t-body mt-2 text-slate-600">
          본인의 Anthropic API 키를 넣으면 웹에서 바로 AI로 문제를 만들 수 있습니다 (BYOK: Bring Your Own Key).
        </p>
      </div>

      <AccountSection
        email={user.email}
        hasPassword={methods.email}
        googleEnabled={isGoogleConfigured()}
        googleLinked={methods.google}
      />

      <CalendarSection origin={publicOriginFrom(process.env)} initialToken={calendarToken} />

      <section aria-labelledby="byok-info" className="t-body space-y-2 rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">
        <h2 id="byok-info" className="t-section text-slate-900">
          알아두세요
        </h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>API 키는 <strong>이 브라우저의 localStorage에만</strong> 저장됩니다. CertiHelp 서버 DB에는 저장되지 않습니다.</li>
          <li>키는 &quot;AI로 문제 생성&quot;을 누를 때만 서버를 거쳐 Anthropic API로 전달되며, 저장하거나 기록하지 않습니다.</li>
          <li>API 사용 비용은 <strong>본인의 Anthropic 계정</strong>에 청구됩니다. 운영자에게 청구되지 않습니다.</li>
          <li>
            무료로 쓰려면 MCP 방식을 권장합니다. Claude 등 이미 쓰는 AI 앱이 CertiHelp의 MCP 도구로 문제를 저장하므로
            API 비용이 들지 않습니다 (설정 방법: 저장소의 <code className="rounded bg-slate-100 px-1">apps/mcp/README.md</code>).
          </li>
          <li>공용 PC에서는 사용 후 키를 삭제하세요.</li>
        </ul>
      </section>

      <SettingsForm />
    </div>
  );
}
