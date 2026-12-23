import { describe, it, expect, beforeEach } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { openDb, type Db } from '../src/db';
import {
  availableArgs,
  countBySubject,
  createExam,
  createReport,
  createSharedQuestions,
  deleteQuestion,
  deleteSharedQuestion,
  deleteUserData,
  getAttempt,
  getDashboardStats,
  getQuestion,
  getSubjectStats,
  getWrongAnswers,
  importSeedSet,
  listQuestions,
  listReports,
  listSharedQuestions,
  listSeedSets,
  ConflictError,
  PermissionError,
  recordAnswer,
  finishAttempt,
  resolveReport,
  saveQuestions,
  setSharedQuestionStatus,
  startAttempt,
  updateQuestion,
  updateSharedQuestion,
  weakestSubject,
  seedSetStatus,
  countSharedByStatus,
  bankTotals,
} from '../src/index';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';

const FIXTURE_DIR = join(import.meta.dirname, 'fixtures', 'seed');
const CERT = 'info-processing-engineer';

const mc = (subject: string, question: string, answer = 0, choices = ['가', '나', '다']) => ({
  subject,
  type: 'multiple_choice',
  question,
  choices,
  answer,
  explanation: `${question} 해설`,
  difficulty: 'medium',
});

async function certId(db: Db, slug = CERT): Promise<number> {
  const r = await db.execute({ sql: 'SELECT id FROM certifications WHERE slug = ?', args: [slug] });
  return Number(r.rows[0].id);
}

async function linkExam(db: Db, examId: number, cert: number): Promise<void> {
  await db.execute({ sql: 'UPDATE exams SET cert_id = ? WHERE id = ?', args: [cert, examId] });
}

async function makeAdmin(db: Db, email: string): Promise<string> {
  const id = await createTestUser(db, email);
  await db.execute({ sql: `UPDATE "user" SET role = 'admin' WHERE id = ?`, args: [id] });
  return id;
}

describe('shared question bank (migration v11)', () => {
  it('keeps personal questions, attempts and answers when the v10 database is migrated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'certihelp-v11-'));
    const url = `file:${join(dir, `${randomUUID()}.db`).replace(/\\/g, '/')}`;

    // A v10 database with data written by raw SQL (the v10 schema has no shared-bank columns yet).
    const old = await openDb({ url, upToVersion: 10 });
    const uid = await createTestUser(old, 'legacy@test.dev');
    await old.execute({ sql: `INSERT INTO exams (name, subjects, time_limit_min, pass_score, created_at, user_id) VALUES ('옛 시험', '[]', 60, 60, 'now', ?)`, args: [uid] });
    const examId = Number((await old.execute('SELECT id FROM exams')).rows[0].id);
    for (const [subject, text, answer] of [['A', '옛 문제 1', 0], ['B', '옛 문제 2', 1]] as const) {
      await old.execute({
        sql: `INSERT INTO questions (exam_id, subject, type, question, choices, answer, explanation, created_by, created_at)
              VALUES (?, ?, 'multiple_choice', ?, '["가","나"]', ?, '', 'mcp', 'now')`,
        args: [examId, subject, text, String(answer)],
      });
    }
    const qids = (await old.execute('SELECT id FROM questions ORDER BY id')).rows.map((r) => Number(r.id));
    const saved = qids.map((id) => ({ id }));
    await old.execute({ sql: `INSERT INTO attempts (exam_id, mode, started_at, finished_at, score, correct, total) VALUES (?, 'practice', 'now', 'now', 50, 1, 2)`, args: [examId] });
    const attempt = { id: Number((await old.execute('SELECT MAX(id) AS id FROM attempts')).rows[0].id) };
    for (const [i, qid] of qids.entries()) {
      await old.execute({ sql: 'INSERT INTO attempt_questions (attempt_id, question_id, position) VALUES (?, ?, ?)', args: [attempt.id, qid, i] });
    }
    await old.execute({ sql: `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, answered_at, seq) VALUES (?, ?, '0', 1, 'now', 1)`, args: [attempt.id, qids[0]] });
    await old.execute({ sql: `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, answered_at, seq) VALUES (?, ?, '0', 0, 'now', 2)`, args: [attempt.id, qids[1]] });
    const before = (await old.execute('SELECT id, exam_id, question FROM questions ORDER BY id')).rows.map((r) => [
      Number(r.id),
      Number(r.exam_id),
      String(r.question),
    ]);
    old.close();

    const db = await openDb({ url });
    // Ids, text and owners are unchanged; attempts and answers still point at the same rows.
    const after = (await db.execute('SELECT id, exam_id, question FROM questions ORDER BY id')).rows.map((r) => [
      Number(r.id),
      Number(r.exam_id),
      String(r.question),
    ]);
    expect(after).toEqual(before);
    const detail = await getAttempt(db, uid, attempt.id);
    expect(detail!.answers.map((a) => a.questionId).sort()).toEqual(saved.map((q) => q.id).sort());
    expect(detail!.answers.find((a) => a.questionId === saved[0].id)!.isCorrect).toBe(true);
    expect(detail!.answers.find((a) => a.questionId === saved[1].id)!.isCorrect).toBe(false);
    // The rebuilt table keeps the integrity rules: a personal question needs an exam, a shared one needs a certification.
    await expect(
      db.execute("INSERT INTO questions (exam_id, subject, type, question, answer, created_by, created_at, scope) VALUES (NULL, 'x', 'short_answer', 'q', '\"a\"', 'import', 'now', 'personal')"),
    ).rejects.toThrow();
    const counts = (await db.execute('SELECT COUNT(*) AS n FROM attempt_answers')).rows[0].n;
    expect(Number(counts)).toBe(2);
    db.close();
  });

  it('rejects a shared question without a certification and a personal one without an exam', async () => {
    const db = await createTestDb();
    await expect(
      db.execute("INSERT INTO questions (exam_id, subject, type, question, answer, created_by, created_at, scope) VALUES (NULL, 'x', 'short_answer', 'q', '\"a\"', 'import', 'now', 'shared')"),
    ).rejects.toThrow();
  });
});

describe('shared question availability', () => {
  let db: Db;
  let owner: string;
  let other: string;
  let admin: string;
  let cert: number;
  let examA: number;
  let examB: number;
  let examNoCert: number;

  beforeEach(async () => {
    db = await createTestDb();
    owner = await createTestUser(db, 'owner@bank.dev');
    other = await createTestUser(db, 'other@bank.dev');
    admin = await makeAdmin(db, 'admin@bank.dev');
    cert = await certId(db);
    const otherCert = await certId(db, 'adsp');
    examA = (await createExam(db, owner, { name: '정보처리 A' })).id;
    examB = (await createExam(db, owner, { name: '정보처리 B' })).id;
    examNoCert = (await createExam(db, owner, { name: '연결 없음' })).id;
    await linkExam(db, examA, cert);
    await linkExam(db, examB, cert);
    // A study space of another user, linked to the same certification.
    const otherExam = (await createExam(db, other, { name: '타인' })).id;
    await linkExam(db, otherExam, cert);
    void otherCert;
  });

  it('TC-BANK-core: available = personal of the space + published shared of its certification', async () => {
    const [p] = (await saveQuestions(db, owner, examA, [mc('데이터베이스', '내 문제')], 'mcp')).saved;
    const shared = await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '공용 발행'), mc('운영체제', '공용 초안')], {
      status: 'draft',
    });
    const [pub, draft] = shared.saved;
    await setSharedQuestionStatus(db, admin, [pub.id], 'published');

    const listed = await listQuestions(db, owner, examA);
    expect(listed.map((q) => q.id).sort()).toEqual([p.id, pub.id].sort());
    expect(listed.find((q) => q.id === pub.id)!.source).toBe('shared');
    expect(listed.find((q) => q.id === p.id)!.source).toBe('personal');
    expect(listed.find((q) => q.id === pub.id)!.examId).toBeNull();

    // Both spaces of the same certification see the shared question; the draft is never listed.
    expect((await listQuestions(db, owner, examB)).map((q) => q.id)).toEqual([pub.id]);
    expect((await listQuestions(db, owner, examA)).some((q) => q.id === draft.id)).toBe(false);

    // Without a certification the shared questions are not part of the space.
    expect(await listQuestions(db, owner, examNoCert)).toEqual([]);

    // Split counts.
    expect(await countBySubject(db, owner, examA)).toEqual([
      expect.objectContaining({ subject: '데이터베이스', count: 2, shared: 1, personal: 1 }),
    ]);
    expect(await bankTotals(db, owner, examA)).toEqual({ shared: 1, personal: 1, total: 2 });
    // The other user's space sees only the shared question, never owner's personal one.
    const otherExam = (await db.execute({ sql: 'SELECT id FROM exams WHERE user_id = ?', args: [other] })).rows[0].id;
    expect((await listQuestions(db, other, Number(otherExam))).map((q) => q.id)).toEqual([pub.id]);
  });

  it('getQuestion: a user reads a published shared question of a linked certification, not a draft, not a foreign personal one', async () => {
    const [p] = (await saveQuestions(db, owner, examA, [mc('데이터베이스', '내 문제')], 'mcp')).saved;
    const { saved } = await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '초안')]);
    const draftId = saved[0].id;
    const pubId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '발행')], { status: 'published' })).saved[0].id;
    expect((await getQuestion(db, owner, pubId))!.source).toBe('shared');
    expect(await getQuestion(db, owner, draftId)).toBeNull();
    expect(await getQuestion(db, other, p.id)).toBeNull(); // another user's personal question
    const stranger = await createTestUser(db, 'stranger@bank.dev'); // no study space at all
    expect(await getQuestion(db, stranger, pubId)).toBeNull();
    expect((await getQuestion(db, other, pubId))!.id).toBe(pubId); // other's space is linked to the cert
  });

  it('startAttempt accepts available shared ids and refuses drafts and foreign ids', async () => {
    const pubId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '발행')], { status: 'published' })).saved[0].id;
    const draftId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '초안')])).saved[0].id;
    const ok = await startAttempt(db, owner, examA, 'practice', [pubId]);
    expect(ok.total).toBe(1);
    await expect(startAttempt(db, owner, examA, 'practice', [draftId])).rejects.toThrow('question not found in exam');
    const foreign = (await saveQuestions(db, other, Number((await db.execute({ sql: 'SELECT id FROM exams WHERE user_id = ?', args: [other] })).rows[0].id), [mc('A', '타인')], 'mcp')).saved[0];
    await expect(startAttempt(db, owner, examA, 'practice', [foreign.id])).rejects.toThrow('question not found in exam');
  });

  it('hidden questions stop being listed and answerable, but past attempts keep their history', async () => {
    const pubId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '곧 숨김', 0)], { status: 'published' })).saved[0].id;
    const attempt = await startAttempt(db, owner, examA, 'practice', [pubId]);
    await setSharedQuestionStatus(db, admin, [pubId], 'hidden');
    expect(await listQuestions(db, owner, examA)).toEqual([]);
    await expect(recordAnswer(db, owner, attempt.id, pubId, 0)).rejects.toThrow('no longer available');
    // History still reads (the attempt stored the question before it was hidden).
    const detail = await getAttempt(db, owner, attempt.id);
    expect(detail!.answers).toEqual([]); // nothing was answered
  });

  it('personal update/delete refuse shared rows with a permission error', async () => {
    const pubId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '공용')], { status: 'published' })).saved[0].id;
    await expect(updateQuestion(db, owner, pubId, mc('데이터베이스', '고침'))).rejects.toBeInstanceOf(PermissionError);
    await expect(deleteQuestion(db, owner, pubId)).rejects.toBeInstanceOf(PermissionError);
    // Still there and unchanged.
    expect((await getQuestion(db, owner, pubId))!.question).toBe('공용');
  });

  it('wrong answers come from this space only, include shared questions and drop hidden ones', async () => {
    const pubId = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '공용 오답', 1)], { status: 'published' })).saved[0].id;
    const a1 = await startAttempt(db, owner, examA, 'practice', [pubId]);
    await recordAnswer(db, owner, a1.id, pubId, 0);
    await finishAttempt(db, owner, a1.id);
    const wrongA = await getWrongAnswers(db, owner, examA);
    expect(wrongA.map((w) => w.question.id)).toEqual([pubId]);
    // Space B (same certification) has not answered it wrong.
    expect(await getWrongAnswers(db, owner, examB)).toEqual([]);
    // Answering it right in space B does not clear the wrong note in space A.
    const b1 = await startAttempt(db, owner, examB, 'practice', [pubId]);
    await recordAnswer(db, owner, b1.id, pubId, 1);
    expect((await getWrongAnswers(db, owner, examA)).map((w) => w.question.id)).toEqual([pubId]);
    // Hidden: gone from wrong notes.
    await setSharedQuestionStatus(db, admin, [pubId], 'hidden');
    expect(await getWrongAnswers(db, owner, examA)).toEqual([]);
  });

  it('subject stats and weakest subject count shared answers per space', async () => {
    const ids = (
      await createSharedQuestions(
        db,
        admin,
        cert,
        [mc('데이터베이스', 'q1', 0), mc('데이터베이스', 'q2', 0), mc('데이터베이스', 'q3', 0), mc('운영체제', 'q4', 0)],
        { status: 'published' },
      )
    ).saved.map((q) => q.id);
    const attempt = await startAttempt(db, owner, examA, 'practice', ids);
    // Three database answers, all wrong; the OS one right.
    await recordAnswer(db, owner, attempt.id, ids[0], 1);
    await recordAnswer(db, owner, attempt.id, ids[1], 1);
    await recordAnswer(db, owner, attempt.id, ids[2], 1);
    await recordAnswer(db, owner, attempt.id, ids[3], 0);
    const stats = await getSubjectStats(db, owner, examA);
    expect(stats.find((s) => s.subject === '데이터베이스')).toEqual({
      subject: '데이터베이스',
      questionCount: 3,
      answeredCount: 3,
      correctRate: 0,
    });
    expect(stats.find((s) => s.subject === '운영체제')!.correctRate).toBe(1);
    expect(await weakestSubject(db, owner, examA)).toBe('데이터베이스');
    // Space B has no answers: no weak subject (needs at least 3 answers).
    expect(await weakestSubject(db, owner, examB)).toBeNull();
  });

  it('dashboard counts shared questions in the bank size and answers per space', async () => {
    const ids = (await createSharedQuestions(db, admin, cert, [mc('데이터베이스', 'd1'), mc('데이터베이스', 'd2')], { status: 'published' })).saved.map((q) => q.id);
    await saveQuestions(db, owner, examA, [mc('운영체제', '내것')], 'mcp');
    const attempt = await startAttempt(db, owner, examA, 'practice', ids);
    await recordAnswer(db, owner, attempt.id, ids[0], 0);
    const stats = await getDashboardStats(db, owner, '2026-12-22');
    // 2 shared (published, linked) + 1 personal.
    expect(stats.totalQuestions).toBe(3);
    expect(stats.totalAnswered).toBe(1);
  });

  it('the availability parameters are the exam id twice', () => {
    expect(availableArgs(7)).toEqual([7, 7]);
  });
});

describe('admin bank functions', () => {
  let db: Db;
  let admin: string;
  let user: string;
  let cert: number;

  beforeEach(async () => {
    db = await createTestDb();
    admin = await makeAdmin(db, 'admin2@bank.dev');
    user = await createTestUser(db, 'user2@bank.dev');
    cert = await certId(db);
  });

  it('refuses every admin function for a user who is not an admin', async () => {
    await expect(createSharedQuestions(db, user, cert, [mc('A', 'x')])).rejects.toBeInstanceOf(PermissionError);
    await expect(setSharedQuestionStatus(db, user, [1], 'published')).rejects.toBeInstanceOf(PermissionError);
    await expect(importSeedSet(db, user, { cert: CERT, version: 1, questions: [] })).rejects.toBeInstanceOf(PermissionError);
    await expect(listReports(db, user)).rejects.toBeInstanceOf(PermissionError);
    await expect(resolveReport(db, user, 1)).rejects.toBeInstanceOf(PermissionError);
  });

  it('createSharedQuestions saves valid items as draft and reports the rejected ones with the reason', async () => {
    const { saved, rejected } = await createSharedQuestions(db, admin, cert, [mc('A', '좋은 문제'), mc('A', '나쁜', 9)]);
    expect(saved).toHaveLength(1);
    expect(saved[0].status).toBe('draft');
    expect(saved[0].reviewedBy).toBeNull();
    expect(rejected.map((r) => r.index)).toEqual([1]);
    expect(rejected[0].error).toContain('answer: 정답 번호(9)가 보기 범위(0-2)를 벗어났습니다');
    expect(await countSharedByStatus(db, cert)).toEqual({ draft: 1, published: 0, hidden: 0 });
  });

  it('publishing stamps the reviewer and time once; personal rows are not touched', async () => {
    const [q] = (await createSharedQuestions(db, admin, cert, [mc('A', '검수')])).saved;
    const personalExam = (await createExam(db, user, { name: '개인' })).id;
    const [p] = (await saveQuestions(db, user, personalExam, [mc('A', '개인')], 'mcp')).saved;
    expect(await setSharedQuestionStatus(db, admin, [q.id, p.id], 'published')).toBe(1);
    const pub = (await listSharedQuestions(db, cert, { status: 'published' }))[0];
    expect(pub.reviewedBy).toBe(admin);
    expect(pub.reviewedAt).not.toBeNull();
    const at = pub.reviewedAt;
    await setSharedQuestionStatus(db, admin, [q.id], 'published'); // already published: no new stamp
    expect((await listSharedQuestions(db, cert, { status: 'published' }))[0].reviewedAt).toBe(at);
    expect((await getQuestion(db, user, p.id))!.status).toBe('published');
  });

  it('listSharedQuestions filters by status, subject and text', async () => {
    await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '정규형 문제'), mc('운영체제', '교착 상태')], { status: 'published' });
    await createSharedQuestions(db, admin, cert, [mc('데이터베이스', '초안 문제')]);
    expect((await listSharedQuestions(db, cert)).length).toBe(3);
    expect((await listSharedQuestions(db, cert, { status: 'draft' })).map((q) => q.question)).toEqual(['초안 문제']);
    expect((await listSharedQuestions(db, cert, { subject: '운영체제' })).map((q) => q.question)).toEqual(['교착 상태']);
    expect((await listSharedQuestions(db, cert, { q: '정규형' })).map((q) => q.question)).toEqual(['정규형 문제']);
  });

  it('updateSharedQuestion validates the whole question and keeps the status', async () => {
    const [q] = (await createSharedQuestions(db, admin, cert, [mc('A', '원래')], { status: 'published' })).saved;
    await expect(updateSharedQuestion(db, admin, q.id, mc('A', '고침', 7))).rejects.toThrow('정답 번호(7)');
    const updated = await updateSharedQuestion(db, admin, q.id, mc('A', '고침', 2));
    expect(updated!.question).toBe('고침');
    expect(updated!.status).toBe('published');
  });

  it('deleteSharedQuestion deletes an unused question and hides one that attempts use', async () => {
    const [unused] = (await createSharedQuestions(db, admin, cert, [mc('A', '안 씀')], { status: 'published' })).saved;
    const [used] = (await createSharedQuestions(db, admin, cert, [mc('A', '씀')], { status: 'published' })).saved;
    const exam = (await createExam(db, user, { name: 'x' })).id;
    await linkExam(db, exam, cert);
    await startAttempt(db, user, exam, 'practice', [used.id]);
    expect(await deleteSharedQuestion(db, admin, unused.id)).toBe('deleted');
    expect(await deleteSharedQuestion(db, admin, used.id)).toBe('hidden');
    expect((await listSharedQuestions(db, cert, { status: 'hidden' })).map((q) => q.id)).toEqual([used.id]);
    expect(await deleteSharedQuestion(db, admin, 999999)).toBe('not-found');
  });

  it('importSeedSet imports drafts, skips existing keys (idempotent), and reports invalid items', async () => {
    const { sets } = listSeedSets({ dir: FIXTURE_DIR });
    expect(sets).toHaveLength(1);
    const first = await importSeedSet(db, admin, sets[0]);
    expect(first).toEqual({ inserted: 3, skipped: 0, rejected: [{ index: 3, error: expect.stringContaining('보기') }], total: 4 });
    const second = await importSeedSet(db, admin, sets[0]);
    expect(second).toEqual({ inserted: 0, skipped: 3, rejected: [{ index: 3, error: expect.any(String) }], total: 4 });
    expect(await countSharedByStatus(db, cert)).toEqual({ draft: 3, published: 0, hidden: 0 });
    const status = await seedSetStatus(db, sets[0]);
    expect(status).toEqual({ total: 4, imported: 3 });
    const keys = (await db.execute("SELECT seed_key FROM questions WHERE scope='shared' ORDER BY id")).rows.map((r) => r.seed_key);
    expect(keys).toEqual([`${CERT}:1:0`, `${CERT}:1:1`, `${CERT}:1:2`]);
    // Drafts are not visible to a user.
    const exam = (await createExam(db, user, { name: 'y' })).id;
    await linkExam(db, exam, cert);
    expect(await listQuestions(db, user, exam)).toEqual([]);
  });

  it('listSeedSets returns [] for a missing folder and reports files that do not match the format', async () => {
    expect(listSeedSets({ dir: join(FIXTURE_DIR, 'nope') })).toEqual({ sets: [], invalid: [] });
    const dir = mkdtempSync(join(tmpdir(), 'certihelp-seed-'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ cert: 'x' }));
    writeFileSync(join(dir, 'broken.json'), '{');
    const r = listSeedSets({ dir });
    expect(r.sets).toEqual([]);
    expect(r.invalid.map((i) => i.file)).toEqual(['bad.json', 'broken.json']);
  });

  it('importSeedSet refuses a seed for a certification that does not exist', async () => {
    await expect(
      importSeedSet(db, admin, { cert: 'no-such-cert', version: 1, questions: [] }),
    ).rejects.toThrow('자격증을 찾을 수 없습니다');
  });
});

describe('question reports', () => {
  let db: Db;
  let admin: string;
  let user: string;
  let other: string;
  let cert: number;
  let shared: number;

  beforeEach(async () => {
    db = await createTestDb();
    admin = await makeAdmin(db, 'admin3@bank.dev');
    user = await createTestUser(db, 'user3@bank.dev');
    other = await createTestUser(db, 'other3@bank.dev');
    cert = await certId(db);
    const exam = (await createExam(db, user, { name: '신고 시험' })).id;
    await linkExam(db, exam, cert);
    const otherExam = (await createExam(db, other, { name: '타인 시험' })).id;
    await linkExam(db, otherExam, cert);
    shared = (await createSharedQuestions(db, admin, cert, [mc('A', '신고 대상')], { status: 'published' })).saved[0].id;
  });

  it('a user reports a visible shared question once per open report; a resolved one can be reported again', async () => {
    const r = await createReport(db, user, shared, { reason: 'wrong_answer', comment: '정답이 틀린 것 같아요' });
    expect(r).toMatchObject({ questionId: shared, reason: 'wrong_answer', comment: '정답이 틀린 것 같아요' });
    await expect(createReport(db, user, shared, { reason: 'typo' })).rejects.toBeInstanceOf(ConflictError);
    await expect(createReport(db, user, shared, { reason: 'typo' })).rejects.toThrow('이미 신고했습니다.');
    // Another user can still report it.
    await createReport(db, other, shared, { reason: 'unclear' });
    const open = await listReports(db, admin);
    expect(open).toHaveLength(2);
    expect(open[0].openReportsOnQuestion).toBe(2);
    // Resolve one; the same user may report again.
    expect(await resolveReport(db, admin, r!.id)).toBe('resolved');
    expect(await resolveReport(db, admin, r!.id)).toBe('already-resolved');
    expect(await resolveReport(db, admin, 999999)).toBe('not-found');
    expect((await listReports(db, admin)).length).toBe(1);
    expect((await listReports(db, admin, { open: false })).length).toBe(1);
    await createReport(db, user, shared, { reason: 'other', comment: null });
    expect((await listReports(db, admin)).length).toBe(2);
  });

  it('rejects a report on a personal question, a hidden one, or an invalid reason; returns null for invisible ones', async () => {
    const exam = (await createExam(db, user, { name: '개인 신고' })).id;
    const [p] = (await saveQuestions(db, user, exam, [mc('A', '개인')], 'mcp')).saved;
    expect(await createReport(db, user, p.id, { reason: 'typo' })).toBeNull();
    const stranger = await createTestUser(db, 'stranger2@bank.dev');
    expect(await createReport(db, stranger, shared, { reason: 'typo' })).toBeNull(); // no linked study space
    await expect(createReport(db, user, shared, { reason: 'rude' })).rejects.toThrow();
    await expect(createReport(db, user, shared, { reason: 'typo', comment: 'x'.repeat(501) })).rejects.toThrow('500자');
  });

  it('deleteUserData removes the reports of that user, clears reviewer marks, and keeps shared questions', async () => {
    await createReport(db, user, shared, { reason: 'typo' });
    await createReport(db, other, shared, { reason: 'other' });
    await deleteUserData(db, admin); // the admin deletes their own data: reviewed_by becomes NULL
    const reviewer = (await db.execute({ sql: 'SELECT reviewed_by FROM questions WHERE id = ?', args: [shared] })).rows[0];
    expect(reviewer.reviewed_by).toBeNull();
    await deleteUserData(db, other);
    const left = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM question_reports' });
    expect(Number(left.rows[0].n)).toBe(1);
    await deleteUserData(db, user);
    expect(Number((await db.execute('SELECT COUNT(*) AS n FROM question_reports')).rows[0].n)).toBe(0);
    expect(Number((await db.execute({ sql: 'SELECT COUNT(*) AS n FROM questions WHERE id = ?', args: [shared] })).rows[0].n)).toBe(1);
  });
});
