import Link from 'next/link';
import { countBySubject, listCertifications, listExams } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { ExamCreateForm } from '../exam-create-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: '내 학습 공간 · CertiHelp' };

/** 내 학습 공간: the user's study spaces (question banks). Signed in only. Formerly the exam list at /. */
export default async function StudyPage() {
  const user = await requireUser();
  const userId = user.id;
  const db = await getDb();
  const certs = new Map((await listCertifications(db)).map((c) => [c.id, c.name]));
  const exams = await Promise.all(
    (await listExams(db, userId)).map(async (exam) => ({
      ...exam,
      questionCount: (await countBySubject(db, userId, exam.id)).reduce((sum, r) => sum + r.count, 0),
    })),
  );

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
      <section aria-labelledby="exam-list-heading" className="space-y-4">
        <div>
          <h1 id="exam-list-heading" className="text-2xl font-bold">
            내 학습 공간
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            문제은행과 모의고사, 오답노트가 모이는 곳입니다.{' '}
            <Link href="/schedules" className="text-indigo-700 hover:underline">
              시험 일정에서 목표 시험을 고르면
            </Link>{' '}
            과목과 시험 시간이 채워진 학습 공간이 만들어집니다.
          </p>
        </div>
        {exams.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
            아직 학습 공간이 없습니다. 시험 일정에서 목표 시험을 등록하거나, 오른쪽에서 직접 만들어 보세요.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {exams.map((exam) => (
              <li key={exam.id}>
                <Link
                  href={`/exams/${exam.id}`}
                  data-testid="exam-card"
                  className="block h-full rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
                >
                  <h2 className="text-lg font-semibold text-slate-900">{exam.name}</h2>
                  {exam.certId !== null && certs.has(exam.certId) && (
                    <p className="mt-1 text-xs font-medium text-indigo-700">연결된 자격증: {certs.get(exam.certId)}</p>
                  )}
                  <p className="mt-2 text-sm text-slate-600">
                    과목: {exam.subjects.length > 0 ? exam.subjects.join(', ') : '미지정'}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    문제 수: <span className="font-medium text-slate-900">{exam.questionCount}</span>개 · 제한시간{' '}
                    {exam.timeLimitMin}분 · 합격 {exam.passScore}점
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside aria-labelledby="create-exam-heading">
        <ExamCreateForm />
      </aside>
    </div>
  );
}
