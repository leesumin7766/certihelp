'use client';

import { CalendarSync, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, SectionHeader } from '../_components/ui';
import { CopyButton } from '../_components/copy-button';

/**
 * 캘린더 구독 주소: one private address that calendar apps subscribe to. It shows the goals and the favorite
 * certifications' dates. Regenerating makes the old address stop working.
 */
export function CalendarSection({ origin, initialToken }: { origin: string; initialToken: string }) {
  const [token, setToken] = useState(initialToken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `${origin}/api/calendar/me.ics?token=${token}`;

  async function regenerate() {
    if (!window.confirm('구독 주소를 새로 만들까요? 지금 주소는 더 이상 동작하지 않으니, 캘린더 앱에서 새 주소로 바꿔 주세요.')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/calendar/token', { method: 'POST' });
      if (!res.ok) throw new Error('주소를 새로 만들지 못했습니다.');
      const json = (await res.json()) as { token: string };
      setToken(json.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : '주소를 새로 만들지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" aria-labelledby="calendar-feed-heading" className="space-y-4">
      <SectionHeader
        id="calendar-feed-heading"
        title="캘린더 구독 주소"
        description="구글 캘린더, 애플 캘린더 등에 'URL로 추가'하면 목표 시험과 관심 자격증의 접수·시험 일정이 자동으로 들어옵니다."
      />
      <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3">
        <CalendarSync aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <p className="t-num min-w-0 flex-1 break-all font-mono text-[13px] text-slate-800" data-testid="calendar-feed-url">
          {url}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={url} label="주소 복사" />
        <Button variant="secondary" size="sm" onClick={regenerate} disabled={busy}>
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          {busy ? '새로 만드는 중…' : '주소 새로 만들기'}
        </Button>
      </div>
      <p className="t-meta">주소를 아는 사람은 일정을 볼 수 있습니다. 공용 기기에 적었다면 새로 만들어 주세요.</p>
      {error && (
        <p role="alert" className="text-[14px] text-rose-700">
          {error}
        </p>
      )}
    </Card>
  );
}
