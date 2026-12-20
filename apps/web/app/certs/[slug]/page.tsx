import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarPlus, ExternalLink, ChevronRight } from 'lucide-react';
import { getCertificationBySlug, listUpcoming, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { getFavoriteCertIds } from '@/lib/favorites';
import { parseId } from '@/lib/http';
import { formatDate, sessionLabel } from '@/lib/schedule-labels';
import { dDayOf, nextEvent } from '@/lib/schedule-view';
import { EVENT_STYLE } from '@/lib/event-style';
import { DISCLAIMER, RegBadge, SourceLine, calendarHref } from '../../_components/schedule-ui';
import { FavoriteButton } from '../../_components/favorite-button';
import { Badge, Card, EmptyState, FOCUS_RING, buttonClass } from '../../_components/ui';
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

/** Certification page: the header with the star and official link, exam facts, upcoming sessions as a timeline, and the
 * "이 시험 준비하기" panel (beside the content on desktop, a sticky button that jumps to it on phones). Public. */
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
  const [sessions, favIds] = await Promise.all([listUpcoming(db, today, { certSlug: cert.slug }), getFavoriteCertIds(user)]);
  const preselected = parseId(first((await searchParams).session) ?? '');

  const prepareSessions: PrepareSession[] = sessions.map((s) => ({
    id: s.id,
    label: `${sessionLabel(s)} · 시험일 ${formatDate(s.examStart)}`,
    examStart: s.examStart,
  }));

  const passRule = cert.passRule
    ? `과목 평균 ${cert.passRule.average}점 이상, 과목당 ${cert.passRule.perSubjectMin}점 이상`
    : '공식 공고에서 확인하세요';
  const isFav = favIds.includes(cert.id);

  return (
    <div className="space-y-8 break-keep pb-20 lg:pb-0">
      <nav aria-label="경로" className="t-meta">
        <Link href="/schedules" className={`rounded hover:underline ${FOCUS_RING}`}>
          시험 일정
        </Link>{' '}
        / {cert.name}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          {/* header */}
          <Card as="section" aria-labelledby="cert-heading" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="t-meta">
                  {cert.category} · {cert.organizer ?? '시행기관 미정'}
                  {cert.grade ? ` · ${cert.grade}` : ''}
                </p>
                <h1 id="cert-heading" className="t-page mt-1 text-slate-900">
                  {cert.name}
                </h1>
              </div>
              <FavoriteButton certId={cert.id} certName={cert.name} signedIn={user !== null} initial={isFav} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cert.officialUrl && (
                <a
                  href={cert.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass('secondary', 'sm')}
                >
                  <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                  시행기관 공식 사이트
                </a>
              )}
              <Badge tone="neutral">{cert.category}</Badge>
            </div>
          </Card>

          {/* exam facts */}
          <Card as="section" aria-labelledby="info-heading">
            <h2 id="info-heading" className="t-section text-slate-900">
              시험 정보
            </h2>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="t-meta">문항 수</dt>
                <dd className="t-num mt-0.5 text-[18px] text-slate-900">{cert.questionCount ? `${cert.questionCount}문항` : '미정'}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="t-meta">시험 시간</dt>
                <dd className="t-num mt-0.5 text-[18px] text-slate-900">{cert.timeLimitMin ? `${cert.timeLimitMin}분` : '미정'}</dd>
              </div>
              <div className="col-span-2 rounded-xl bg-slate-50 p-3.5 sm:col-span-1">
                <dt className="t-meta">합격 기준</dt>
                <dd className="mt-0.5 text-[15px] font-medium text-slate-900">{passRule}</dd>
              </div>
            </dl>
            {cert.subjects.length > 0 && (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full text-[15px]">
                  <caption className="mb-2 text-left font-medium text-slate-700">과목 구성</caption>
                  <thead className="text-left text-[13px] text-slate-500">
                    <tr>
                      <th scope="col" className="whitespace-nowrap py-1 pr-4 font-medium">과목</th>
                      <th scope="col" className="whitespace-nowrap py-1 font-medium">문항 수</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cert.subjects.map((s) => (
                      <tr key={s.name}>
                        <td className="py-2 pr-4 text-slate-800">{s.name}</td>
                        <td className="t-num whitespace-nowrap py-2 text-slate-800">{s.questionCount ? `${s.questionCount}문항` : '미정'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="t-meta mt-4">
              정보 출처: {cert.source === 'qnet' ? '한국산업인력공단 Q-Net' : '시행기관 공고'} · 정보 갱신일 {formatDate(cert.updatedAt.slice(0, 10))}
            </p>
          </Card>

          {/* timeline */}
          <section aria-labelledby="sessions-heading" className="space-y-3">
            <h2 id="sessions-heading" className="t-section text-slate-900">
              다가오는 시험 일정
            </h2>
            {sessions.length === 0 ? (
              <EmptyState
                title="등록된 일정이 없습니다."
                description="공식 공고가 확인되면 일정이 등록됩니다. 그 전에도 목표 날짜를 직접 정해 준비를 시작할 수 있습니다."
              />
            ) : (
              <ol className="space-y-4">
                {sessions.map((s) => {
                  const next = nextEvent(s, today);
                  const events = [
                    { k: 'reg-start', label: '접수 시작', date: s.regStart },
                    { k: 'reg-end', label: '접수 마감', date: s.regEnd },
                    { k: 'exam', label: '시험일', date: s.examStart },
                    { k: 'result', label: '합격 발표', date: s.resultDate },
                  ].filter((e): e is { k: string; label: string; date: string } => e.date !== null);
                  return (
                    <li key={s.id} className="relative pl-6" data-testid="session-timeline-item">
                      <span className="absolute left-0 top-1.5 h-3 w-3 rounded-full border-2 border-white bg-indigo-600 ring-1 ring-indigo-200" aria-hidden="true" />
                      <Card className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="t-body font-semibold text-slate-900">
                            {sessionLabel(s)}{' '}
                            <span className="text-slate-500">· 시험일 {formatDate(s.examStart)}</span>{' '}
                            <span className="t-num whitespace-nowrap text-indigo-700">({dDayOf(s.examStart, today)})</span>
                          </p>
                          <RegBadge status={s.regStatus} />
                        </div>
                        <ul className="grid gap-2 sm:grid-cols-2">
                          {events.map((e) => {
                            const tone = e.k === 'reg-start' || e.k === 'reg-end' ? EVENT_STYLE.reg : e.k === 'exam' ? EVENT_STYLE.exam : EVENT_STYLE.result;
                            return (
                              <li key={e.k} className="flex items-center gap-2 text-[14px] text-slate-700">
                                <span className={`inline-block h-2 w-2 rounded-full ${tone.dot}`} aria-hidden="true" />
                                <span className="w-16 shrink-0 text-slate-500">{e.label}</span>
                                <span className="t-num text-slate-900">{formatDate(e.date)}</span>
                              </li>
                            );
                          })}
                        </ul>
                        {next && <p className="t-meta">다음 일정: {next.label} · {formatDate(next.date)}</p>}
                        <SourceLine session={s} />
                        <div className="flex flex-wrap gap-2">
                          <a href={calendarHref(s.id)} className={buttonClass('ghost', 'sm')}>
                            <CalendarPlus aria-hidden="true" className="h-3.5 w-3.5" />
                            캘린더에 추가
                          </a>
                          <Link href={`/certs/${cert.slug}?session=${s.id}#prepare`} className={buttonClass("ghost", "sm")}>
                            이 회차 준비하기
                            <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <p className="t-meta border-t border-slate-200 pt-5">{DISCLAIMER}</p>
        </div>

        {/* prepare panel: beside the content on desktop */}
        <aside aria-label="이 시험 준비하기 패널" className="lg:sticky lg:top-24">
          <section id="prepare" aria-labelledby="prepare-heading" className="scroll-mt-24 space-y-3">
            <h2 id="prepare-heading" className="t-section text-slate-900">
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
        </aside>
      </div>

      {/* phones: a fixed button above the bottom tab bar jumps to the panel */}
      <div className="fixed inset-x-4 bottom-20 z-20 lg:hidden">
        <Link href="#prepare" className={`${buttonClass('primary', 'md', 'w-full shadow-lg')}`}>
          이 시험 준비하기
        </Link>
      </div>
    </div>
  );
}
