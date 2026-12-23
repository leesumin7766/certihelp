import Link from 'next/link';
import type { DashboardStats } from '@certihelp/core';
import { formatPercent } from '@/lib/format';
import { buttonClass } from './ui';

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** "12/20(일)" */
function dayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${WEEKDAY[d.getUTCDay()]})`;
}

/** Short form for the narrow column labels: "12/20" over "일". */
function shortDayLabel(date: string): { md: string; wd: string } {
  const d = new Date(`${date}T00:00:00Z`);
  return { md: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`, wd: WEEKDAY[d.getUTCDay()] };
}

/**
 * Learning stats: four numbers, the last 7 days as bars (CSS only, each bar carries its number as text), weak subjects
 * and the wrong-note shortcut. Used on the home page and the study page.
 */
export function StatsPanel({ stats, today }: { stats: DashboardStats; today: string }) {
  const max = Math.max(1, ...stats.days.map((d) => d.answered));
  const week = stats.days.reduce((sum, d) => sum + d.answered, 0);
  const weekCorrect = stats.days.reduce((sum, d) => sum + d.correct, 0);
  const isEmpty = stats.totalAnswered === 0;

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="최근 7일 푼 문제" value={`${week}개`} testId="stat-week-answered" />
        <Stat label="최근 7일 정답률" value={formatPercent(week ? weekCorrect / week : null)} testId="stat-week-rate" />
        <Stat label="오답노트 남은 문제" value={`${stats.wrongCount}개`} testId="stat-wrong" />
        <Stat label="전체 문제 수" value={`${stats.totalQuestions}개`} testId="stat-total-questions" />
      </dl>

      {isEmpty ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-[15px] text-slate-700">
          아직 푼 문제가 없습니다. 학습 공간에서 연습 모드로 한 문제만 풀어 보세요. 여기에 날짜별 기록이 쌓입니다.
        </p>
      ) : (
        <div>
          <p id="stats-chart-title" className="t-meta mb-2 font-medium text-slate-700">
            날짜별 푼 문제 수 (오늘 {dayLabel(today)})
          </p>
          <div role="img" aria-labelledby="stats-chart-title" className="flex h-36 items-end gap-2 rounded-xl bg-slate-50 p-3">
            {stats.days.map((d) => (
              <div key={d.date} className="flex h-full flex-1 flex-col justify-end gap-1">
                <div className="t-num text-center text-xs text-slate-700" aria-hidden="true">
                  {d.answered}
                </div>
                <div
                  className={`w-full rounded-t-md ${d.date === today ? 'bg-indigo-600' : 'bg-indigo-300'}`}
                  style={{ height: `${Math.max(d.answered ? 6 : 2, Math.round((d.answered / max) * 100))}%` }}
                  title={`${dayLabel(d.date)} ${d.answered}문제`}
                />
              </div>
            ))}
          </div>
          <ul className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] text-slate-500" aria-label="날짜별 기록">
            {stats.days.map((d) => {
              const short = shortDayLabel(d.date);
              return (
                <li key={d.date} title={dayLabel(d.date)}>
                  <span className="block whitespace-nowrap">{short.md}</span>
                  <span className="block">{short.wd}</span>
                  <span className="block whitespace-nowrap font-medium text-slate-700">{d.answered}문제</span>
                  <span className="hidden whitespace-nowrap sm:block">{formatPercent(d.correctRate)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="text-[15px] font-semibold text-slate-900">취약 과목 Top 3</h3>
          {stats.weakSubjects.length === 0 ? (
            <p className="t-meta mt-1">과목별로 5문제 이상 풀면 정답률이 낮은 과목을 보여 드려요.</p>
          ) : (
            <ol className="mt-2 space-y-1.5 text-[15px]">
              {stats.weakSubjects.map((s, i) => (
                <li key={s.subject} className="flex items-baseline justify-between gap-3">
                  <span className="break-keep text-slate-800">
                    {i + 1}. {s.subject}
                  </span>
                  <span className="t-num whitespace-nowrap text-[13px] text-slate-600">
                    정답률 {formatPercent(s.correctRate)} ({s.answered}문제)
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-slate-900">오답 다시 풀기</h3>
          {stats.wrongByExam.length === 0 ? (
            <p className="t-meta mt-1">지금은 남은 오답이 없습니다. 틀린 문제는 자동으로 여기에 모입니다.</p>
          ) : (
            <ul className="mt-2 space-y-2 text-[15px]">
              {stats.wrongByExam.map((w) => (
                <li key={w.examId} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-keep text-slate-800">
                    {w.name} <span className="text-slate-500">({w.count}개)</span>
                  </span>
                  <Link href={`/exams/${w.examId}/wrong`} className={buttonClass('secondary', 'sm')}>
                    오답 다시 풀기
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <dt className="t-meta break-keep">{label}</dt>
      <dd className="t-num mt-1 text-[22px] leading-7 text-slate-900 whitespace-nowrap" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
