'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { authClient } from '@/lib/auth-client';

/** Korean labels for the scopes an MCP connector can ask for. `openid` is implied and not listed. */
const SCOPE_LABELS: Record<string, string> = {
  profile: '프로필 정보 (이름)',
  email: '이메일 주소',
  offline_access: '다시 로그인하지 않고 연결 유지',
};

/** The plugin answers in RFC 7591 client-metadata form (`client_name`). */
interface PublicClient {
  client_id?: string;
  client_name?: string;
}

export function ConsentForm() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id');
  const scopes = (searchParams.get('scope') ?? '').split(/[ +]/).filter((s) => s && s !== 'openid');
  const [clientName, setClientName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!clientId) {
      setError('연결 요청 정보가 없습니다. 연결을 다시 시작하세요.');
      return;
    }
    let cancelled = false;
    authClient
      .$fetch<PublicClient>('/oauth2/public-client', { method: 'GET', query: { client_id: clientId } })
      .then((res) => {
        if (cancelled) return;
        if (res.error || !res.data) setError('연결 앱 정보를 불러오지 못했습니다.');
        else setClientName(res.data.client_name?.trim() || '이름 없는 앱');
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  async function decide(accept: boolean) {
    setPending(true);
    setError(null);
    const res = await authClient.$fetch<{ redirect?: boolean; url?: string }>('/oauth2/consent', {
      method: 'POST',
      body: { accept },
    });
    if (res.error || !res.data?.url) {
      setPending(false);
      setError('요청을 처리하지 못했습니다. 연결을 다시 시작하세요.');
      return;
    }
    // The client's redirect_uri (with the authorization code, or with error=access_denied when refused).
    window.location.href = res.data.url;
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1 className="text-2xl font-bold">연결 허용</h1>
      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        {clientName ? (
          <p className="text-sm leading-relaxed">
            <strong className="font-semibold">{clientName}</strong>이(가){' '}
            <strong className="font-semibold">CertiHelp 시험 데이터에 접근하려고 합니다.</strong>
          </p>
        ) : (
          !error && <p className="text-sm text-slate-500">연결 앱 정보를 확인하는 중입니다.</p>
        )}
        {scopes.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">요청 권한</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {scopes.map((scope) => (
                <li key={scope}>{SCOPE_LABELS[scope] ?? scope}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-slate-500">
          허용하면 이 앱은 로그인한 계정의 시험, 문제, 오답, 요약본을 MCP 도구로 읽고 저장할 수 있습니다.
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            disabled={pending || !clientName}
            onClick={() => decide(false)}
            className="flex-1 rounded-md border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            거부
          </button>
          <button
            type="button"
            disabled={pending || !clientName}
            onClick={() => decide(true)}
            className="flex-1 rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            허용
          </button>
        </div>
      </div>
    </div>
  );
}
