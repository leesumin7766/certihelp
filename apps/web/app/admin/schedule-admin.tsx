'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { CertSubject, Certification, ExamSession, RegStatus } from '@certihelp/core';
import { REG_STATUS_BADGE, REG_STATUS_LABEL, STAGE_LABEL, formatDate, registrationPeriod } from '@/lib/schedule-labels';

export type AdminCert = Certification;
export type AdminSession = ExamSession & { certName: string; certSlug: string; regStatus: RegStatus };

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:bg-slate-100';
const buttonClass =
  'inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium whitespace-nowrap text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60';
const linkButtonClass = 'whitespace-nowrap text-sm font-medium text-indigo-700 hover:underline disabled:opacity-60';

/** Empty input -> null; otherwise the number (NaN stays NaN and the server rejects it). */
function numOrNull(value: FormDataEntryValue | null): number | null {
  const s = String(value ?? '').trim();
  return s === '' ? null : Number(s);
}
function textOrNull(value: FormDataEntryValue | null): string | null {
  const s = String(value ?? '').trim();
  return s === '' ? null : s;
}

/** One subject per line: "과목명" or "과목명, 문항 수". */
function parseSubjects(text: string): CertSubject[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, count] = line.split(',').map((p) => p.trim());
      return { name, questionCount: count ? Number(count) : null };
    });
}

function subjectsToText(subjects: CertSubject[]): string {
  return subjects.map((s) => (s.questionCount === null ? s.name : `${s.name}, ${s.questionCount}`)).join('\n');
}

/** Shows the server's Korean message, or a generic one. Returns the JSON body on success. */
async function postJson(url: string, method: 'POST' | 'PUT', body: unknown): Promise<{ ok: true; json: unknown } | { ok: false; error: string }> {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.error ?? '저장하지 못했습니다. 다시 시도하세요.' };
  return { ok: true, json };
}

/** Admin catalog and schedule management. The server re-checks every rule; the form only makes entry easy. */
export function ScheduleAdmin({ certs, sessions, today }: { certs: AdminCert[]; sessions: AdminSession[]; today: string }) {
  const [editingCert, setEditingCert] = useState<AdminCert | 'new' | null>(null);
  const [editingSession, setEditingSession] = useState<AdminSession | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();

  /** "작년 회차로 {year}년 초안 만들기": drafts for next year from this year's rounds. Existing rounds are never touched. */
  async function copyYear(c: AdminCert) {
    const year = Number(today.slice(0, 4)) + 1;
    if (!window.confirm(`${c.name}의 ${year - 1}년 회차를 바탕으로 ${year}년 초안을 만들까요? 초안은 공식 공고를 확인해 저장하기 전까지 사용자에게 보이지 않습니다.`)) return;
    const r = await postJson('/api/admin/exam-sessions/copy-year', 'POST', { certId: c.id, year });
    if (!r.ok) {
      setMessage(r.error);
      return;
    }
    const json = r.json as { created: number; skipped: number };
    setMessage(`${c.name} ${year}년 초안 ${json.created}개를 만들었습니다${json.skipped ? ` (이미 있는 ${json.skipped}개는 건너뜀)` : ''}. 공식 공고를 확인해 하나씩 저장하세요.`);
    router.refresh();
  }

  async function removeSession(s: AdminSession) {
    if (!window.confirm(`${s.certName} ${s.year}년 ${s.round}회 일정을 삭제할까요?`)) return;
    const res = await fetch(`/api/admin/exam-sessions/${s.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(json.error ?? '삭제하지 못했습니다.');
      return;
    }
    setMessage('일정을 삭제했습니다.');
    if (editingSession !== null && editingSession !== 'new' && editingSession.id === s.id) setEditingSession(null);
    router.refresh();
  }

  return (
    <div className="space-y-10">
      {message && (
        <p role="status" className="rounded-md bg-slate-100 px-4 py-2 text-sm text-slate-800">
          {message}
        </p>
      )}

      <section aria-labelledby="certs-admin-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="certs-admin-heading" className="text-lg font-semibold">
              자격증 ({certs.length})
            </h2>
            <p className="text-sm text-slate-600">공식 정보(시행기관, 문항·시간·합격 기준)를 관리합니다. 값이 없으면 비워 두세요.</p>
          </div>
          <button type="button" className={buttonClass} onClick={() => setEditingCert('new')}>
            새 자격증 추가
          </button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm" data-testid="admin-cert-table">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">자격증</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">시행기관</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">문항 · 시간</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">출처</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium"><span className="sr-only">작업</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {certs.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <span className="font-medium text-slate-900">{c.name}</span>
                    <span className="block text-xs text-slate-500">{c.slug}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{c.organizer ?? '미정'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {c.questionCount ? `${c.questionCount}문항` : '문항 미정'} · {c.timeLimitMin ? `${c.timeLimitMin}분` : '시간 미정'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{c.source === 'qnet' ? 'Q-Net' : '수동 입력'}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" className={`${linkButtonClass} mr-3`} onClick={() => setEditingCert(c)}>
                      수정
                    </button>
                    <button
                      type="button"
                      className="whitespace-nowrap text-sm font-medium text-indigo-700 hover:underline"
                      onClick={() => copyYear(c)}
                      data-testid="copy-year-button"
                    >
                      작년 회차로 {Number(today.slice(0, 4)) + 1}년 초안 만들기
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editingCert !== null && (
          <Panel title={editingCert === 'new' ? '새 자격증' : `${editingCert.name} 수정`}>
            <CertForm
              key={editingCert === 'new' ? 'new' : editingCert.id}
              initial={editingCert === 'new' ? null : editingCert}
              onDone={(saved) => {
                setEditingCert(null);
                setMessage(`${saved} 정보를 저장했습니다.`);
                router.refresh();
              }}
              onCancel={() => setEditingCert(null)}
            />
          </Panel>
        )}
      </section>

      <section aria-labelledby="sessions-admin-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="sessions-admin-heading" className="text-lg font-semibold">
              회차 일정 ({sessions.length})
            </h2>
            <p className="text-sm text-slate-600">
              출처 URL은 필수입니다. 저장하면 최종 확인일이 오늘({formatDate(today)})로 기록됩니다.
            </p>
          </div>
          <button
            type="button"
            className={buttonClass}
            disabled={certs.length === 0}
            onClick={() => setEditingSession('new')}
          >
            새 회차 추가
          </button>
        </div>

        {sessions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            등록된 회차가 없습니다. 공식 공고를 확인해 회차를 추가하세요. 공식 공고가 확인되면 일정이 등록됩니다.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm" data-testid="admin-session-table">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">자격증</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">회차</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">상태</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">접수 기간</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">시험일</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">출처 · 확인일</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium"><span className="sr-only">작업</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} data-testid="admin-session-row" data-draft={s.isDraft ? 'true' : 'false'}>
                    <td className="px-4 py-3 font-medium text-slate-900">{s.certName}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {s.year}년 {s.round}회{STAGE_LABEL[s.stage] ? ` ${STAGE_LABEL[s.stage]}` : ''}
                      {s.isDraft && (
                        <span className="ml-2 inline-flex whitespace-nowrap rounded-full border border-dashed border-slate-400 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700" data-testid="draft-badge">
                          초안
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${REG_STATUS_BADGE[s.regStatus]}`}>
                        {REG_STATUS_LABEL[s.regStatus]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{registrationPeriod(s)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{formatDate(s.examStart)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {s.sourceUrl ? (
                        <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                          출처 링크
                        </a>
                      ) : (
                        '출처 없음'
                      )}
                      <span className="block whitespace-nowrap">확인 {formatDate(s.checkedAt)}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button type="button" className={`${linkButtonClass} mr-3`} onClick={() => setEditingSession(s)}>
                        수정
                      </button>
                      <button type="button" className="whitespace-nowrap text-sm font-medium text-rose-700 hover:underline" onClick={() => removeSession(s)}>
                        삭제
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {editingSession !== null && (
          <Panel title={editingSession === 'new' ? '새 회차 추가' : `${editingSession.certName} ${editingSession.year}년 ${editingSession.round}회 수정`}>
            <SessionForm
              key={editingSession === 'new' ? 'new' : editingSession.id}
              initial={editingSession === 'new' ? null : editingSession}
              certs={certs}
              today={today}
              onDone={() => {
                setEditingSession(null);
                setMessage('일정을 저장했습니다.');
                router.refresh();
              }}
              onCancel={() => setEditingSession(null)}
            />
          </Panel>
        )}
      </section>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-indigo-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-base font-semibold text-slate-900">{title}</h3>
      {children}
    </div>
  );
}

function CertForm({
  initial,
  onDone,
  onCancel,
}: {
  initial: AdminCert | null;
  onDone: (name: string) => void;
  onCancel: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const avg = numOrNull(d.get('passAverage'));
    const per = numOrNull(d.get('passPerSubjectMin'));
    const body = {
      slug: String(d.get('slug') ?? '').trim(),
      name: String(d.get('name') ?? '').trim(),
      category: String(d.get('category') ?? '').trim() || 'IT',
      organizer: textOrNull(d.get('organizer')),
      grade: textOrNull(d.get('grade')),
      subjects: parseSubjects(String(d.get('subjects') ?? '')),
      questionCount: numOrNull(d.get('questionCount')),
      timeLimitMin: numOrNull(d.get('timeLimitMin')),
      passRule: avg !== null && per !== null ? { average: avg, perSubjectMin: per } : null,
      officialUrl: textOrNull(d.get('officialUrl')),
      source: String(d.get('source') ?? 'manual'),
      sourceCode: initial?.sourceCode ?? null,
    };
    setPending(true);
    setError(null);
    const r = await postJson('/api/admin/certs', 'POST', body);
    setPending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onDone(body.name);
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" aria-label="자격증 정보">
      <label className="text-sm text-slate-700">
        슬러그 (영문 주소)
        <input name="slug" required defaultValue={initial?.slug ?? ''} readOnly={initial !== null} placeholder="예: sqld" pattern="[a-z0-9][a-z0-9-]*" className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        이름
        <input name="name" required defaultValue={initial?.name ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        분야
        <input name="category" defaultValue={initial?.category ?? 'IT'} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        시행기관
        <input name="organizer" defaultValue={initial?.organizer ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        등급
        <input name="grade" defaultValue={initial?.grade ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        출처 구분
        <select name="source" defaultValue={initial?.source ?? 'manual'} className={inputClass}>
          <option value="manual">수동 입력</option>
          <option value="qnet">Q-Net</option>
        </select>
      </label>
      <label className="text-sm text-slate-700">
        문항 수 (전체)
        <input name="questionCount" type="number" min={0} defaultValue={initial?.questionCount ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        시험 시간 (분)
        <input name="timeLimitMin" type="number" min={1} defaultValue={initial?.timeLimitMin ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        합격 기준: 평균 점수
        <input name="passAverage" type="number" min={0} max={100} defaultValue={initial?.passRule?.average ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        합격 기준: 과목당 최저 점수
        <input name="passPerSubjectMin" type="number" min={0} max={100} defaultValue={initial?.passRule?.perSubjectMin ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700 sm:col-span-2">
        시행기관 공식 주소 (https://)
        <input name="officialUrl" type="url" defaultValue={initial?.officialUrl ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700 sm:col-span-2">
        과목 (한 줄에 하나: &quot;과목명, 문항 수&quot;)
        <textarea name="subjects" rows={4} defaultValue={subjectsToText(initial?.subjects ?? [])} className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? '저장 중…' : '저장'}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className="text-sm text-slate-600 hover:underline">
          취소
        </button>
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

function SessionForm({
  initial,
  certs,
  today,
  onDone,
  onCancel,
}: {
  initial: AdminSession | null;
  certs: AdminCert[];
  today: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      year: numOrNull(d.get('year')),
      round: numOrNull(d.get('round')),
      stage: String(d.get('stage') ?? 'single'),
      regStart: textOrNull(d.get('regStart')),
      regEnd: textOrNull(d.get('regEnd')),
      examStart: textOrNull(d.get('examStart')) ?? '',
      examEnd: textOrNull(d.get('examEnd')),
      resultDate: textOrNull(d.get('resultDate')),
      source: initial?.source ?? 'manual',
      sourceUrl: textOrNull(d.get('sourceUrl')),
    };
    setPending(true);
    setError(null);
    const r = initial
      ? await postJson(`/api/admin/exam-sessions/${initial.id}`, 'PUT', body)
      : await postJson('/api/admin/exam-sessions', 'POST', { ...body, certId: Number(d.get('certId')) });
    setPending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onDone();
  }

  const defaultCert = initial?.certId ?? certs[0]?.id;
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="회차 정보">
      <label className="text-sm text-slate-700 sm:col-span-2 lg:col-span-1">
        자격증
        <select name="certId" required defaultValue={defaultCert} disabled={initial !== null} className={inputClass}>
          {certs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm text-slate-700">
        연도
        <input name="year" type="number" required min={2000} max={2100} defaultValue={initial?.year ?? Number(today.slice(0, 4))} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        회차
        <input name="round" type="number" required min={1} max={99} defaultValue={initial?.round ?? 1} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        단계
        <select name="stage" defaultValue={initial?.stage ?? 'single'} className={inputClass}>
          <option value="single">단일</option>
          <option value="written">필기</option>
          <option value="practical">실기</option>
        </select>
      </label>
      <label className="text-sm text-slate-700">
        접수 시작일
        <input name="regStart" type="date" defaultValue={initial?.regStart ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        접수 마감일
        <input name="regEnd" type="date" defaultValue={initial?.regEnd ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        시험일 (필수)
        <input name="examStart" type="date" required defaultValue={initial?.examStart ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        시험 종료일
        <input name="examEnd" type="date" defaultValue={initial?.examEnd ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700">
        합격 발표일
        <input name="resultDate" type="date" defaultValue={initial?.resultDate ?? ''} className={inputClass} />
      </label>
      <label className="text-sm text-slate-700 sm:col-span-2 lg:col-span-3">
        출처 URL (필수: 공식 공고 주소)
        <input name="sourceUrl" type="url" required defaultValue={initial?.sourceUrl ?? ''} placeholder="https://" className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? '저장 중…' : initial?.isDraft ? '공식 공고 확인 후 저장' : '저장'}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className="text-sm text-slate-600 hover:underline">
          취소
        </button>
        <p className="text-xs text-slate-500">
          {initial?.isDraft
            ? '초안은 저장하기 전까지 사용자에게 보이지 않습니다. 공식 공고의 날짜를 확인해 저장하면 공개됩니다.'
            : '저장하면 최종 확인일이 오늘로 기록됩니다.'}
        </p>
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
