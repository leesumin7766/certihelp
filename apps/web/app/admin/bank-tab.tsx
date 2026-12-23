import Link from 'next/link';
import {
  countSharedByStatus,
  listCertifications,
  listReports,
  listSharedQuestions,
  listUsers,
  QUESTION_STATUSES,
  REPORT_REASONS,
  seedSetStatus,
  sharedSubjects,
  type QuestionStatus,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import { loadSeedSets } from '@/lib/seed';
import { BankTable, type BankRow } from './bank-admin';
import { ReportsAdmin, type ReportView } from './reports-admin';
import { SeedImport, type SeedSetView } from './seed-import';

const REASON_LABEL: Record<(typeof REPORT_REASONS)[number], string> = {
  wrong_answer: '정답이 틀렸어요',
  typo: '오탈자',
  unclear: '문제가 불분명해요',
  other: '기타',
};
const STATUS_LABEL: Record<QuestionStatus, string> = { draft: '초안', published: '공개', hidden: '숨김' };

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/**
 * 문제은행 tab: the shared question bank of one certification. Cert selector, counts per status, default question sets
 * to import (as drafts), the table with filters and multi-select publish/hide, and the open reports.
 */
export async function BankTab({ adminId, sp }: { adminId: string; sp: Search }) {
  const db = await getDb();
  const certs = await listCertifications(db);
  const wanted = first(sp.cert);
  const cert = certs.find((c) => String(c.id) === wanted) ?? certs.find((c) => c.slug === 'info-processing-engineer') ?? certs[0];

  const statusParam = first(sp.status);
  const status = (QUESTION_STATUSES as readonly string[]).includes(statusParam) ? (statusParam as QuestionStatus) : undefined;
  const subject = first(sp.subject) || undefined;
  const q = first(sp.q).trim() || undefined;

  const certBase = (extra: Record<string, string | undefined> = {}) => {
    const params = new URLSearchParams({ tab: 'bank' });
    if (cert) params.set('cert', String(cert.id));
    for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
    return `/admin?${params.toString()}`;
  };

  if (!cert) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
        자격증이 없습니다. 먼저 &quot;자격증·일정&quot; 탭에서 자격증을 추가하세요.
      </p>
    );
  }

  const [counts, subjects, questions, reports, users] = await Promise.all([
    countSharedByStatus(db, cert.id),
    sharedSubjects(db, cert.id),
    listSharedQuestions(db, cert.id, { status, subject, q }),
    listReports(db, adminId, { open: true }),
    listUsers(db),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name || u.email]));

  const seeds = loadSeedSets();
  const setsForCert: SeedSetView[] = [];
  for (const set of seeds.sets.filter((s) => s.cert === cert.slug)) {
    const st = await seedSetStatus(db, set);
    setsForCert.push({ cert: set.cert, title: set.title, version: set.version, license: set.license, count: st.total, imported: st.imported });
  }

  const rows: BankRow[] = questions.map((r) => ({
    id: r.id,
    subject: r.subject,
    type: r.type,
    question: r.question,
    choices: r.choices,
    answer: r.answer,
    explanation: r.explanation,
    difficulty: r.difficulty,
    status: r.status,
    reviewedBy: r.reviewedBy ? userName.get(r.reviewedBy) ?? '알 수 없음' : null,
    reviewedAt: r.reviewedAt ? formatDateTime(r.reviewedAt) : null,
    openReports: r.openReports,
    certId: r.certId,
  }));
  const reportRows: ReportView[] = reports.map((r) => ({
    id: r.id,
    questionId: r.questionId,
    subject: r.question.subject,
    question: r.question.question,
    reason: REASON_LABEL[r.reason],
    comment: r.comment,
    createdAt: formatDateTime(r.createdAt),
    openOnQuestion: r.openReportsOnQuestion,
    bankHref: `${certBase()}#bank-q-${r.questionId}`,
  }));
  const total = counts.draft + counts.published + counts.hidden;

  return (
    <div className="space-y-8">
      <section aria-labelledby="bank-cert-heading" className="space-y-3">
        <h2 id="bank-cert-heading" className="text-lg font-semibold">
          자격증 선택
        </h2>
        <nav aria-label="자격증" className="flex flex-wrap gap-2">
          {certs.map((c) => (
            <Link
              key={c.id}
              href={`/admin?tab=bank&cert=${c.id}`}
              aria-current={c.id === cert.id ? 'page' : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${
                c.id === cert.id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {c.name}
            </Link>
          ))}
        </nav>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4" data-testid="bank-counts">
          {(['draft', 'published', 'hidden'] as const).map((s) => (
            <div key={s} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm text-slate-600">{STATUS_LABEL[s]}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900" data-testid={`bank-count-${s}`}>
                {counts[s].toLocaleString('ko-KR')}
              </p>
            </div>
          ))}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-600">열린 신고</p>
            <p className="mt-1 text-2xl font-bold text-slate-900" data-testid="bank-count-reports">
              {reports.length.toLocaleString('ko-KR')}
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          {cert.name}: 공용 문제 {total}개. 사용자에게는 &quot;공개&quot;된 문제만 보입니다. 초안·숨김은 보이지 않습니다.
        </p>
      </section>

      <section aria-labelledby="seed-heading" className="space-y-3">
        <h2 id="seed-heading" className="text-lg font-semibold">
          기본 문제 세트
        </h2>
        <p className="text-sm text-slate-600">
          세트를 가져오면 초안으로 들어갑니다. 내용을 검수한 뒤 &quot;공개&quot;해야 학습 공간에 나타납니다. 이미 가져온 문제는 다시 들어가지 않습니다.
        </p>
        {setsForCert.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">
            이 자격증의 기본 문제 세트가 아직 없습니다 (packages/core/seed 폴더에 파일을 추가하면 나타납니다).
          </p>
        ) : (
          <div className="space-y-3">
            {setsForCert.map((s) => (
              <SeedImport key={`${s.cert}:${s.version}`} set={s} />
            ))}
          </div>
        )}
        {seeds.invalid.length > 0 && (
          <p className="text-xs text-amber-800">
            형식이 맞지 않아 건너뛴 세트: {seeds.invalid.map((i) => `${i.file} (${i.error})`).join(' / ')}
          </p>
        )}
      </section>

      <section aria-labelledby="bank-list-heading" className="space-y-3">
        <h2 id="bank-list-heading" className="text-lg font-semibold">
          공용 문제
        </h2>
        <form method="get" action="/admin" className="flex flex-wrap items-end gap-2 text-sm" data-testid="bank-filter">
          <input type="hidden" name="tab" value="bank" />
          <input type="hidden" name="cert" value={String(cert.id)} />
          <label className="flex flex-col gap-1">
            <span className="text-slate-600">상태</span>
            <select name="status" defaultValue={status ?? ''} className="rounded-md border border-slate-300 bg-white px-2 py-1.5">
              <option value="">전체</option>
              <option value="draft">초안</option>
              <option value="published">공개</option>
              <option value="hidden">숨김</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-600">과목</span>
            <select name="subject" defaultValue={subject ?? ''} className="rounded-md border border-slate-300 bg-white px-2 py-1.5">
              <option value="">전체</option>
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-600">검색</span>
            <input name="q" defaultValue={q ?? ''} placeholder="문제·해설 내용" className="rounded-md border border-slate-300 px-2 py-1.5" />
          </label>
          <button type="submit" className="rounded-md bg-slate-800 px-3 py-1.5 font-medium text-white hover:bg-slate-700">
            적용
          </button>
          <Link href={certBase()} className="py-1.5 text-slate-600 hover:underline">
            초기화
          </Link>
        </form>
        <BankTable rows={rows} />
      </section>

      <section aria-labelledby="reports-heading" className="space-y-3">
        <h2 id="reports-heading" className="text-lg font-semibold">
          신고 (열린 것)
        </h2>
        <p className="text-sm text-slate-600">사용자가 보낸 문제 신고입니다. 문제를 고친 뒤 &quot;해결&quot;을 누르세요. 이 자격증과 무관한 신고도 함께 보입니다.</p>
        <ReportsAdmin reports={reportRows} />
      </section>
    </div>
  );
}
