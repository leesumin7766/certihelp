import Link from 'next/link';
import { countBySubject, listExams } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { ExamCreateForm } from './exam-create-form';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await requireUser();
  const userId = user.id;
  const db = await getDb();
  const exams = await Promise.all(
    (await listExams(db, userId)).map(async (exam) => ({
      ...exam,
      questionCount: (await countBySubject(db, userId, exam.id)).reduce((sum, r) => sum + r.count, 0),
    })),
  );

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
      <section aria-labelledby="exam-list-heading" className="space-y-4">
        <h1 id="exam-list-heading" className="text-2xl font-bold">
          시험 목록
        </h1>
        {exams.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
            아직 등록된 시험이 없습니다. 오른쪽에서 시험을 등록해 보세요.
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
