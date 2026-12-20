import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCertificationBySlug, listUpcoming, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { parseId } from '@/lib/http';
import { formatDate, sessionLabel, dDayOf } from '@/lib/schedule-view';
import { DISCLAIMER, RegBadge, SourceLine } from '../../_components/schedule-ui';
import { PrepareForm, type PrepareSession } from './prepare-form';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const cert = await getCertificationBySlug(await getDb(), (await params).slug);
  return { title: cert ? `${cert.name} · CertiHelp` : 'CertiHelp' };
}

/** Certification page: what the exam is, its schedule, and the "이 시험 준비하기" form. Public. */
export default async function CertificationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Search>;
}) {
  const { slug } = await params;
  const db = await getDb();
  const cert = await getCertificationBySlug(db, slug);
  if (!cert) notFound();
  const today = todayInSeoul();
  const user = await getCurrentUser();
  const sessions = await listUpcoming(db, today, { certSlug: cert.slug });
  const preselected = parseId(first((await searchParams).session) ?? '');

  const prepareSessions: PrepareSession[] = sessions.map((s) => ({
    id: s.id,
    label: `${sessionLabel(s)} · 시험일 ${formatDate(s.examStart)}`,
    examStart: s.examStart,
  }));

  const passRule = cert.passRule
    ? `과목 평균 ${cert.passRule.average}점 이상, 과목당 ${cert.passRule.perSubjectMin}점 이상`
    : '공식 공고에서 확인하세요';

  return (
    <div className="space-y-8 break-keep">
      <nav aria-label="경로" className="text-sm text-slate-500">
        <Link href="/schedules" className="hover:underline">
          시험 일정
        </Link>{' '}
        / {cert.name}
      </nav>

      <section aria-labelledby="cert-heading" className="space-y-3">
        <div>
          <p className="text-sm text-slate-600">
            {cert.category} · {cert.organizer ?? '시행기관 미정'}
            {cert.grade ? ` · ${cert.grade}` : ''}
          </p>
          <h1 id="cert-heading" className="mt-1 text-2xl font-bold text-slate-900">
            {cert.name}
          </h1>
        </div>
        {cert.officialUrl && (
          <a
            href={cert.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex text-sm font-medium text-indigo-700 hover:underline"
          >
            시행기관 공식 사이트 열기
          </a>
        )}
      </section>

      <section aria-labelledby="info-heading" className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="info-heading" className="text-lg font-semibold text-slate-900">
          시험 정보
        </h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">문항 수</dt>
            <dd className="font-medium text-slate-900">{cert.questionCount ? `${cert.questionCount}문항` : '미정'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">시험 시간</dt>
            <dd className="font-medium text-slate-900">{cert.timeLimitMin ? `${cert.timeLimitMin}분` : '미정'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">합격 기준</dt>
            <dd className="font-medium text-slate-900">{passRule}</dd>
          </div>
        </dl>
        {cert.subjects.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="mb-2 text-left font-medium text-slate-700">과목 구성</caption>
              <thead className="text-left text-slate-500">
                <tr>
                  <th scope="col" className="whitespace-nowrap py-1 pr-4 font-medium">과목</th>
                  <th scope="col" className="whitespace-nowrap py-1 font-medium">문항 수</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cert.subjects.map((s) => (
                  <tr key={s.name}>
                    <td className="py-1.5 pr-4 text-slate-800">{s.name}</td>
                    <td className="whitespace-nowrap py-1.5 text-slate-800">{s.questionCount ? `${s.questionCount}문항` : '미정'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-4 text-xs text-slate-500">
          정보 출처: {cert.source === 'qnet' ? '한국산업인력공단 Q-Net' : '시행기관 공고'} · 정보 갱신일 {formatDate(cert.updatedAt.slice(0, 10))}
        </p>
      </section>

      <section aria-labelledby="sessions-heading" className="space-y-3">
        <h2 id="sessions-heading" className="text-lg font-semibold text-slate-900">
          다가오는 시험 일정
        </h2>
        {sessions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
            등록된 일정이 없습니다. 공식 공고가 확인되면 일정이 등록됩니다. 그 전에도 목표 날짜를 직접 정해 준비를 시작할 수 있습니다.
          </p>
        ) : (
          <ul className="space-y-3">
            {sessions.map((s) => (
              <li key={s.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-slate-900">
                    {sessionLabel(s)} · 시험일 {formatDate(s.examStart)}{' '}
                    <span className="text-indigo-700">({dDayOf(s.examStart, today)})</span>
                  </p>
                  <RegBadge status={s.regStatus} />
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  접수 {s.regStart && s.regEnd ? `${formatDate(s.regStart)} ~ ${formatDate(s.regEnd)}` : '일정 미정'} · 발표 {formatDate(s.resultDate)}
                </p>
                <div className="mt-2">
                  <SourceLine session={s} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="prepare" aria-labelledby="prepare-heading" className="scroll-mt-6 space-y-3">
        <h2 id="prepare-heading" className="text-lg font-semibold text-slate-900">
          이 시험 준비하기
        </h2>
        <PrepareForm
          certSlug={cert.slug}
          certName={cert.name}
          sessions={prepareSessions}
          preselectedSessionId={preselected}
          today={today}
          signedIn={user !== null}
          returnPath={`/certs/${cert.slug}${preselected ? `?session=${preselected}` : ''}`}
        />
      </section>

      <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-900">{DISCLAIMER}</p>
    </div>
  );
}
