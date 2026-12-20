import Link from 'next/link';
import { notFound } from 'next/navigation';
import { countBySubject, effectivePassRule, getAttemptResult, getExam, getSubjectStats, listAttempts, listQuestions } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime, formatPercent, MODE_LABEL } from '@/lib/format';
import { ruleShort, verdictOf } from '@/lib/pass-view';
import { parseId } from '@/lib/http';
import { ExamManage } from './exam-manage';
import { GeneratePanel } from './generate-panel';
import { ImportForm } from './import-form';
import { QuestionManageList } from './question-manage';
import { requireUser } from '@/lib/session';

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

export default async function ExamDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const userId = user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  const passRule = exam ? (await effectivePassRule(db, exam.id)).rule : null;
  if (!exam || examId === null) notFound();

  const stats = await getSubjectStats(db, userId, examId);
  const questionCount = (await countBySubject(db, userId, examId)).reduce((sum, r) => sum + r.count, 0);
  const attempts = await listAttempts(db, userId, examId, 10);
  // Finished attempts carry their verdict: stored when they finished, judged now for older ones.
  const verdicts = new Map(
    await Promise.all(
      attempts
        .filter((a) => a.finishedAt !== null && !a.abandoned && a.score !== null)
        .map(async (a) => {
          const r = (await getAttemptResult(db, userId, a.id))!;
          return [a.id, r.judgement ? verdictOf(r.judgement, r.rule) : null] as const;
        }),
    ),
  );
  const questions = await listQuestions(db, userId, examId, { limit: 500 });

  const modes = [
    { href: `/exams/${examId}/solve?mode=practice`, label: '연습 모드', desc: '한 문제씩 풀고 바로 정답 확인', primary: true },
    { href: `/exams/${examId}/solve?mode=mock`, label: '모의고사', desc: 'CBT 형식, 타이머와 일괄 채점' },
    { href: `/exams/${examId}/wrong`, label: '오답노트', desc: '틀린 문제만 다시 풀기' },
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
            {passRule ? ruleShort(passRule) : `합격 ${exam.passScore}점`} · 문제{' '}
            <span data-testid="question-count" className="font-semibold text-slate-900">
              {questionCount}
            </span>
            개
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
        <div className="grid gap-3 sm:grid-cols-4">
          {modes.map((m) => (
            <Link
              key={m.label}
              href={m.href}
              className={`rounded-lg border p-4 transition hover:shadow ${
                m.primary
                  ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border-slate-200 bg-white hover:border-indigo-300'
              }`}
            >
              <span className="block font-semibold">{m.label}</span>
              <span className={`mt-1 block text-xs ${m.primary ? 'text-indigo-100' : 'text-slate-500'}`}>{m.desc}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="stats-heading" className="space-y-3">
        <h2 id="stats-heading" className="text-lg font-semibold">
          과목별 현황
        </h2>
        {stats.length === 0 ? (
          <p className="text-sm text-slate-600">문제가 없습니다. 아래에서 문제를 가져오세요.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">과목</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">문제 수</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">푼 문제 수</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">정답률</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium"><span className="sr-only">바로가기</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.map((s) => (
                  <tr key={s.subject} data-testid="subject-row">
                    <th scope="row" className="px-4 py-2 text-left font-medium">{s.subject}</th>
                    <td className="px-4 py-2 text-right tabular-nums" data-testid="subject-question-count">{s.questionCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums" data-testid="subject-answered-count">{s.answeredCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums" data-testid="subject-correct-rate">{formatPercent(s.correctRate)}</td>
                    <td className="px-4 py-2 text-right">
                      <Link
                        href={`/exams/${examId}/solve?mode=practice&subject=${encodeURIComponent(s.subject)}`}
                        className="text-indigo-600 hover:underline"
                      >
                        이 과목 연습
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

      <section aria-labelledby="import-heading" className="space-y-3">
        <h2 id="import-heading" className="text-lg font-semibold">
          문제 가져오기 (JSON)
        </h2>
        <p className="text-sm text-slate-600">
          보통은 Claude 등 AI에 MCP 도구(<code className="rounded bg-slate-100 px-1">save_questions</code>)로 문제를 만들게 합니다. 직접 만든
          JSON을 붙여넣을 때는 아래 형식을 따르세요. 배열 또는 <code className="rounded bg-slate-100 px-1">{'{"questions": [...]}'}</code>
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

      <section aria-labelledby="generate-heading" className="space-y-3">
        <h2 id="generate-heading" className="text-lg font-semibold">
          AI로 문제 만들기 (BYOK)
        </h2>
        <p className="text-sm text-slate-600">본인의 Anthropic API 키로 이 웹에서 바로 문제를 만듭니다. 선택 기능이며, 무료 방식은 MCP 도구를 쓰는 것입니다.</p>
        <GeneratePanel examId={examId} subjects={exam.subjects} />
      </section>

      <section aria-labelledby="preview-heading" className="space-y-3">
        <h2 id="preview-heading" className="text-lg font-semibold">
          문제 목록 미리보기
        </h2>
        {questions.length === 0 ? (
          <p className="text-sm text-slate-600">등록된 문제가 없습니다.</p>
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
              }))}
            />
          </details>
        )}
      </section>
    </div>
  );
}
