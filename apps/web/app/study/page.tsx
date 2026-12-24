import Link from 'next/link';
import { BookOpen, ClipboardList, Timer, Target } from 'lucide-react';
import {
  answeredCountByExam,
  getDashboardStats,
  goalTarget,
  lastActivityByExam,
  listCertifications,
  listExams,
  listGoals,
  passRulesByExam,
  questionCountsByExam,
  studyProgress,
  todayInSeoul,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { formatDate } from '@/lib/schedule-labels';
import { ruleShort } from '@/lib/pass-view';
import { dDayOf } from '@/lib/schedule-view';
import { ExamCreateForm } from '../exam-create-form';
import { Badge, buttonClass, Card, EmptyState, FOCUS_RING } from '../_components/ui';
import { tracePage } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

export const metadata = { title: '내 학습 공간 · CertiHelp' };

/** 내 학습 공간: the user's study spaces (question banks). Signed in only. Formerly the exam list at /. */
async function StudyPage() {
  const user = await requireUser();
  const userId = user.id;
  const today = todayInSeoul();
  const db = await getDb();
  // Every read of this page is independent of the others: one round-trip wave.
  const [certs, exams, goals, lastByExam, stats, answeredByExam, questionCounts, passRules] = await Promise.all([
    listCertifications(db),
    listExams(db, userId),
    listGoals(db, userId, today),
    lastActivityByExam(db, userId),
    getDashboardStats(db, userId, today),
    answeredCountByExam(db, userId),
    questionCountsByExam(db, userId),
    passRulesByExam(db, userId),
  ]);
  const certName = new Map(certs.map((c) => [c.id, c.name]));
  const certQuestions = new Map(certs.map((c) => [c.id, c.questionCount]));
  const goalByExam = new Map(goals.filter((g) => g.examId !== null).map((g) => [g.examId!, g]));
  const wrongByExam = new Map(stats.wrongByExam.map((w) => [w.examId, w.count]));
  const cards = exams.map((exam) => ({
    ...exam,
    questionCount: questionCounts.get(exam.id) ?? 0,
    passRule: passRules.get(exam.id)!.rule,
  }));

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem] lg:items-start">
      <section aria-labelledby="exam-list-heading" className="min-w-0 space-y-5">
        <header className="space-y-1">
          <h1 id="exam-list-heading" className="t-page text-slate-900">
            내 학습 공간
          </h1>
          <p className="t-body text-slate-600">
            문제은행과 모의고사, 오답노트가 모이는 곳입니다.{' '}
            <Link href="/schedules" className={`rounded text-indigo-700 hover:underline ${FOCUS_RING}`}>
              시험 일정에서 목표 시험을 고르면
            </Link>{' '}
            과목과 시험 시간이 채워진 학습 공간이 만들어집니다.
          </p>
        </header>

        {cards.length === 0 ? (
          <EmptyState
            title="아직 학습 공간이 없습니다."
            description="시험 일정에서 목표 시험을 등록하거나, 오른쪽에서 직접 만들어 보세요."
            action={
              <Link href="/schedules" className={buttonClass('primary', 'sm')}>
                시험 일정 보기
              </Link>
            }
          />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {cards.map((exam) => {
              const goal = goalByExam.get(exam.id);
              const wrong = wrongByExam.get(exam.id) ?? 0;
              const last = lastByExam.get(exam.id);
              // The target comes from the linked certification (3× its questions), 100 when the space has none.
              const progress = studyProgress(
                answeredByExam.get(exam.id) ?? 0,
                exam.questionCount,
                goalTarget(exam.certId !== null ? certQuestions.get(exam.certId) : null),
              );
              return (
                <li key={exam.id}>
                  <Card as="article" className="flex h-full flex-col gap-3 break-keep" data-testid="exam-card">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="t-section text-slate-900">
                          <Link href={`/exams/${exam.id}`} data-testid="exam-card-link" className={`rounded hover:underline ${FOCUS_RING}`}>
                            {exam.name}
                          </Link>
                        </h2>
                        {exam.certId !== null && certName.has(exam.certId) && (
                          <p className="mt-1">
                            <Badge tone="indigo">{certName.get(exam.certId)}</Badge>
                          </p>
                        )}
                      </div>
                      {goal && (
                        <span className="flex shrink-0 flex-col items-end">
                          <span className="t-num text-[22px] leading-6 text-indigo-700" data-testid="study-dday">
                            {dDayOf(goal.targetDate, today)}
                          </span>
                          <span className="t-meta whitespace-nowrap">목표 {formatDate(goal.targetDate)}</span>
                        </span>
                      )}
                    </div>
                    <dl className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-slate-50 p-2.5">
                        <dt className="t-meta">문제</dt>
                        <dd className="t-num text-[17px] text-slate-900">{exam.questionCount}개</dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2.5">
                        <dt className="t-meta">오답</dt>
                        <dd className="t-num text-[17px] text-slate-900">{wrong}개</dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2.5">
                        <dt className="t-meta">최근 연습</dt>
                        <dd className="t-num text-[13px] text-slate-900">{last ? formatDate(last) : '없음'}</dd>
                      </div>
                    </dl>
                    <div className="space-y-1">
                      <p className="t-num text-sm text-slate-800" data-testid="study-progress">
                        푼 문제 {progress.answered} / 목표 {progress.target}
                      </p>
                      {progress.bankShort && (
                        <p className="t-meta">
                          <Link href={`/exams/${exam.id}`} className="font-medium text-indigo-700 hover:underline">
                            문제를 더 추가하면 실전처럼 연습할 수 있어요
                          </Link>
                        </p>
                      )}
                    </div>
                    <p className="t-meta">
                      과목: {exam.subjects.length > 0 ? exam.subjects.join(', ') : '미지정'} · 제한시간 {exam.timeLimitMin}분 · {ruleShort(exam.passRule)}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      <Link href={`/exams/${exam.id}/solve?mode=practice`} className={buttonClass('primary', 'sm')}>
                        <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
                        연습
                      </Link>
                      <Link href={`/exams/${exam.id}/solve?mode=mock`} className={buttonClass('secondary', 'sm')}>
                        <Timer aria-hidden="true" className="h-3.5 w-3.5" />
                        모의고사
                      </Link>
                      {wrong > 0 && (
                        <Link href={`/exams/${exam.id}/wrong`} className={buttonClass('ghost', 'sm')}>
                          <ClipboardList aria-hidden="true" className="h-3.5 w-3.5" />
                          오답 다시 풀기
                        </Link>
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}

        {goals.length > 0 && (
          <p className="t-meta flex items-center gap-1.5">
            <Target aria-hidden="true" className="h-3.5 w-3.5" />
            목표 시험 {goals.length}개가 연결되어 있습니다. 홈 화면에서 D-day를 확인하세요.
          </p>
        )}
      </section>

      <aside aria-labelledby="create-exam-heading" className="min-w-0 lg:sticky lg:top-24">
        <ExamCreateForm />
      </aside>
    </div>
  );
}

export default tracePage('/study', StudyPage);
