import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  countBySubject,
  effectivePassRule,
  getAttemptResults,
  getExam,
  getSubjectStats,
  listAttempts,
  dailySetDoneOn,
  listQuestions,
  loadMockInputs,
  planMock,
  reviewQueue,
  shortSubjects,
  todayInSeoul,
  weakestSubjectOf,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime, formatPercent, MODE_LABEL, topicParticle } from '@/lib/format';
import { ruleShort, verdictOf } from '@/lib/pass-view';
import { parseId } from '@/lib/http';
import { ExamManage } from './exam-manage';
import { GeneratePanel } from './generate-panel';
import { ImportForm } from './import-form';
import { QuestionManageList } from './question-manage';
import { PracticeLauncher } from './practice-launcher';
import { requireUser } from '@/lib/session';
import { tracePage } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

const SAMPLE_JSON = `[
  {
    "subject": "데이터베이스",
    "type": "multiple_choice",
    "question": "다음 중 제3정규형(3NF)의 조건으로 옳은 것은?",
    "choices": ["원자값만 가진다", "부분 함수 종속이 없다", "이행적 함수 종속이 없다", "후보키가 없다"],
    "answer": 2,
    "explanation": "이행적 함수 종속을 제거한 상태가 3NF이다.",
    "difficulty": "medium",
    "source_ref": "3장 p.42"
  },
  {
    "subject": "운영체제",
    "type": "short_answer",
    "question": "프로세스 상태 중 입출력 완료를 기다리는 상태의 이름은?",
    "answer": "대기 상태",
    "explanation": "입출력 요청 후 완료를 기다리는 상태를 대기(blocked) 상태라 한다.",
    "difficulty": "easy"
  }
]`;

async function ExamDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const userId = user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const today = todayInSeoul();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  if (!exam || examId === null) notFound();

  // Every read of the page that does not need another one runs together: one round-trip wave. Each repo function
  // checks the study space's ownership itself, so nothing here reads another user's data.
  const [passRuleInfo, statsRows, countRows, attempts, questions, dailyDone, mockInputs, reviewItems] = await Promise.all([
    effectivePassRule(db, exam.id),
    getSubjectStats(db, userId, examId),
    countBySubject(db, userId, examId),
    listAttempts(db, userId, examId, 10),
    listQuestions(db, userId, examId, { limit: 500 }),
    dailySetDoneOn(db, userId, examId, today),
    loadMockInputs(db, userId, examId),
    reviewQueue(db, userId, examId, today),
  ]);
  const passRule = passRuleInfo.rule;

  // Subjects in the study space's own order (the certification's order), then any others alphabetically.
  const subjectRank = (name: string) => {
    const i = exam.subjects.indexOf(name);
    return i === -1 ? exam.subjects.length : i;
  };
  const bySubjectOrder = <T extends { subject: string }>(rows: T[]) =>
    [...rows].sort((a, b) => subjectRank(a.subject) - subjectRank(b.subject) || a.subject.localeCompare(b.subject));
  const stats = bySubjectOrder(statsRows);
  // The bank totals are the sums of the per-subject counts (the same numbers bankTotals gives).
  const shared = countRows.reduce((sum, r) => sum + r.shared, 0);
  const personal = countRows.reduce((sum, r) => sum + r.personal, 0);
  const totals = { shared, personal, total: shared + personal };
  const subjectCounts = bySubjectOrder(countRows);
  const weak = weakestSubjectOf(statsRows);
  // Finished attempts carry their verdict: stored when they finished, judged now for older ones (one read for all).
  const verdictAttempts = attempts.filter((a) => a.finishedAt !== null && !a.abandoned && a.score !== null);
  const results = await getAttemptResults(db, userId, verdictAttempts.map((a) => a.id));
  const verdicts = new Map(
    verdictAttempts.map((a) => {
      const r = results.get(a.id)!;
      return [a.id, r.judgement ? verdictOf(r.judgement, r.rule) : null] as const;
    }),
  );
  const empty = totals.total === 0;
  const subjectNames = subjectCounts.map((s) => s.subject);

  // Real-format mock plans: the numbers on the buttons and the 문제 부족 notes come from the same plan the start uses.
  const fullPlan = planMock(mockInputs, 'full');
  const quickPlan = planMock(mockInputs, 'quick');
  const mockShortage = shortSubjects(fullPlan);
  const mockButtons = [
    { kind: 'full' as const, label: '실전 모의고사', plan: fullPlan, testId: 'mock-full' },
    { kind: 'quick' as const, label: '빠른 모의고사', plan: quickPlan, testId: 'mock-quick' },
  ];

  // Spaced review: questions whose review is due today or earlier (docs/UX-REVIEW-2026-12.md #9).
  const reviewCount = reviewItems.length;

  const modes = [
    { href: `/exams/${examId}/wrong`, label: '오답노트', desc: '틀린 문제만 다시 풀기', badge: reviewCount > 0 ? `복습할 문제 ${reviewCount}개` : null },
    { href: `/exams/${examId}/summaries`, label: '요약본', desc: '요약본 목록' },
  ];

  return (
    <div className="space-y-8">
      <section aria-labelledby="exam-title" className="space-y-4">
        <div>
          <p className="text-sm text-slate-500">
            <Link href="/study" className="hover:underline">
              내 학습 공간
            </Link>{' '}
            / 대시보드
          </p>
          <h1 id="exam-title" className="mt-1 text-2xl font-bold">
            {exam.name}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            과목 {exam.subjects.length > 0 ? exam.subjects.join(', ') : '미지정'} · 제한시간 {exam.timeLimitMin}분 ·{' '}
            {passRule ? ruleShort(passRule) : `합격 ${exam.passScore}점`}
          </p>
          <p className="mt-2 text-sm text-slate-700" data-testid="bank-summary">
            문제{' '}
            <span data-testid="question-count" className="font-semibold text-slate-900">
              {totals.total}
            </span>
            개{' '}
            <span className="text-slate-500">
              (공용{' '}
              <span data-testid="bank-shared-count" className="font-medium text-slate-800">
                {totals.shared}
              </span>{' '}
              · 내 문제{' '}
              <span data-testid="bank-personal-count" className="font-medium text-slate-800">
                {totals.personal}
              </span>
              )
            </span>
          </p>
        </div>

        <ExamManage
          exam={{
            id: exam.id,
            name: exam.name,
            subjects: exam.subjects,
            timeLimitMin: exam.timeLimitMin,
            passScore: exam.passScore,
          }}
        />

        {empty && (
          <div data-testid="empty-bank" className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
            <p className="font-semibold">
              {exam.certId !== null ? '이 자격증의 공용 문제를 준비 중입니다' : '아직 풀 수 있는 문제가 없습니다'}
            </p>
            <p className="mt-1 text-amber-900">
              {exam.certId !== null
                ? '운영자가 문제를 검수해 공개하면 이 학습 공간에서 바로 연습할 수 있습니다. 그 전에는 아래 "문제 직접 추가 (고급)"에서 문제를 넣을 수 있습니다.'
                : '아래 "문제 직접 추가 (고급)"에서 문제를 가져오거나 AI로 만들 수 있습니다.'}
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-indigo-600 bg-indigo-600 p-4 text-white">
            <span className="block font-semibold">연습</span>
            <span className="mt-1 block text-xs text-indigo-100">한 문제씩 풀고 바로 정답 확인</span>
            <div className="mt-3">
              <PracticeLauncher examId={examId} subjects={subjectNames} weakSubject={weak} dailyDone={dailyDone} />
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4" data-testid="mock-card">
            <span className="block font-semibold">모의고사</span>
            <span className="mt-1 block text-xs text-slate-500">CBT 형식, 타이머와 일괄 채점</span>
            <div className="mt-3 flex flex-col gap-2">
              {mockButtons.map((b) =>
                b.plan.questionIds.length === 0 ? (
                  <span key={b.kind} className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-400">
                    {b.label} (문제 없음)
                  </span>
                ) : (
                  <Link
                    key={b.kind}
                    href={`/exams/${examId}/solve?mode=mock&kind=${b.kind}`}
                    data-testid={b.testId}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100"
                  >
                    {b.label} ({b.plan.questionIds.length}문항 · {b.plan.timeLimitMin}분)
                  </Link>
                ),
              )}
            </div>
          </div>
          {modes.map((m) => (
            <Link
              key={m.label}
              href={m.href}
              className="rounded-lg border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow"
            >
              <span className="flex flex-wrap items-center gap-2 font-semibold">
                {m.label}
                {m.badge && (
                  <span data-testid="review-badge" className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    {m.badge}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-xs text-slate-500">{m.desc}</span>
            </Link>
          ))}
        </div>
        {mockShortage.length > 0 && (
          <div data-testid="mock-shortage" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-semibold">모의고사 문제가 부족해 일부 과목이 덜 출제됩니다</p>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {mockShortage.map((p) => (
                <li key={p.subject}>
                  {p.subject}{topicParticle(p.subject)} {p.wanted}문항 중 {p.picked}문항만 출제됩니다 (문제 부족)
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="stats-heading" className="space-y-3">
        <h2 id="stats-heading" className="text-lg font-semibold">
          과목별 현황
        </h2>
        {stats.length === 0 ? (
          <p className="text-sm text-slate-600">아직 과목별 문제가 없습니다.</p>
        ) : (
          <div className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="whitespace-nowrap px-2 py-2 font-medium sm:px-4">과목</th>
                  <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium sm:px-4">문제 수</th>
                  <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium sm:px-4">푼 문제 수</th>
                  <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium sm:px-4">정답률</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium sm:px-4"><span className="sr-only">바로가기</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.map((s) => (
                  <tr key={s.subject} data-testid="subject-row">
                    <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-medium sm:px-4">{s.subject}</th>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums sm:px-4" data-testid="subject-question-count">{s.questionCount}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums sm:px-4" data-testid="subject-answered-count">{s.answeredCount}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums sm:px-4" data-testid="subject-correct-rate">{formatPercent(s.correctRate)}</td>
                    <td className="px-2 py-2 text-right sm:px-4">
                      <Link
                        href={`/exams/${examId}/solve?mode=practice&subject=${encodeURIComponent(s.subject)}`}
                        aria-label={`${s.subject} 이 과목 연습`}
                        className="whitespace-nowrap text-indigo-600 hover:underline"
                      >
                        <span className="sm:hidden">연습</span>
                        <span className="hidden sm:inline">이 과목 연습</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="attempts-heading" className="space-y-3">
        <h2 id="attempts-heading" className="text-lg font-semibold">
          최근 응시 기록
        </h2>
        {attempts.length === 0 ? (
          <p className="text-sm text-slate-600">아직 응시 기록이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {attempts.map((a) => (
              <li key={a.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <Link href={`/attempts/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                  {MODE_LABEL[a.mode]} · {formatDateTime(a.startedAt)}
                </Link>
                {a.finishedAt === null ? (
                  <Link
                    href={`/exams/${examId}/solve?mode=${a.mode}`}
                    data-testid="resume-link"
                    className="font-medium text-indigo-700 hover:underline"
                  >
                    이어서 풀기
                  </Link>
                ) : (
                  <span className="flex items-center gap-2 text-slate-600">
                    {`${a.score}점 (${a.correct}/${a.total})`}
                    {verdicts.get(a.id) && (
                      <span
                        data-testid="recent-verdict"
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          verdicts.get(a.id)!.tone === 'pass' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                        }`}
                      >
                        {verdicts.get(a.id)!.label}
                      </span>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="preview-heading" className="space-y-3">
        <h2 id="preview-heading" className="text-lg font-semibold">
          문제 목록 미리보기
        </h2>
        {questions.length === 0 ? (
          <p className="text-sm text-slate-600">풀 수 있는 문제가 없습니다.</p>
        ) : (
          <details className="rounded-lg border border-slate-200 bg-white">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-700">
              {questions.length}개 문제 펼쳐 보기
            </summary>
            <QuestionManageList
              questions={questions.map((q) => ({
                id: q.id,
                subject: q.subject,
                type: q.type,
                question: q.question,
                choices: q.choices,
                answer: q.answer,
                explanation: q.explanation,
                difficulty: q.difficulty,
                source: q.source,
              }))}
            />
          </details>
        )}
      </section>

      <details data-testid="advanced-section" open={empty} className="group rounded-lg border border-slate-200 bg-white">
        <summary className="cursor-pointer select-none px-5 py-4 text-base font-semibold text-slate-800">
          문제 직접 추가 (고급)
          <span className="ml-2 text-sm font-normal text-slate-500">JSON 가져오기 · AI 연결(MCP) · 내 API 키</span>
        </summary>
        <div className="space-y-8 border-t border-slate-200 px-5 pb-6 pt-5">
          <section aria-labelledby="import-heading" className="space-y-3">
            <h2 id="import-heading" className="text-lg font-semibold">
              문제 가져오기 (JSON)
            </h2>
            <p className="text-sm text-slate-600">
              직접 만든 JSON을 붙여넣을 때는 아래 형식을 따르세요. 배열 또는 <code className="rounded bg-slate-100 px-1">{'{"questions": [...]}'}</code>
              를 받습니다.
            </p>
            <details className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <summary className="cursor-pointer font-medium text-slate-700">예시 형식 보기</summary>
              <pre className="mt-3 overflow-x-auto rounded bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{SAMPLE_JSON}</pre>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-slate-600">
                <li>
                  <code>type</code>: <code>multiple_choice</code>(보기 2~6개, <code>answer</code>는 0부터 시작하는 보기 번호) 또는{' '}
                  <code>short_answer</code>(<code>answer</code>는 문자열)
                </li>
                <li>
                  <code>difficulty</code>: <code>easy</code> · <code>medium</code> · <code>hard</code>
                </li>
              </ul>
            </details>
            <ImportForm examId={examId} />
          </section>

          <section aria-labelledby="mcp-heading" className="space-y-3">
            <h2 id="mcp-heading" className="text-lg font-semibold">
              AI 연결(MCP)로 만들기
            </h2>
            <p className="text-sm text-slate-600">
              Claude 등 AI 앱에 MCP 도구(<code className="rounded bg-slate-100 px-1">save_questions</code>)를 연결하면 AI가 자료로 문제를 만들어 이 학습 공간에 저장합니다.
              자세한 연결 방법은 <Link href="/guide#mcp" className="text-indigo-700 hover:underline">사용 안내</Link>를 보세요.
            </p>
          </section>

          <section aria-labelledby="generate-heading" className="space-y-3">
            <h2 id="generate-heading" className="text-lg font-semibold">
              AI로 문제 만들기 (BYOK)
            </h2>
            <p className="text-sm text-slate-600">본인의 Anthropic API 키로 이 웹에서 바로 문제를 만듭니다. 선택 기능입니다.</p>
            <GeneratePanel examId={examId} subjects={exam.subjects} />
          </section>
        </div>
      </details>
    </div>
  );
}

export default tracePage('/exams/[id]', ExamDashboardPage);
