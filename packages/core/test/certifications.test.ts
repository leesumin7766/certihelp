import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import {
  CERTIFICATION_CATALOG,
  getCertificationBySlug,
  listCertifications,
  seedCertifications,
  upsertCertification,
  type Db,
} from '../src/index';

describe('TC-CORE-21 certification catalog', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('migration v7 seeds the eight IT certifications with the agreed facts', async () => {
    const all = await listCertifications(db, { category: 'IT' });
    expect(all.map((c) => c.slug).sort()).toEqual(CERTIFICATION_CATALOG.map((c) => c.slug).sort());
    expect(all).toHaveLength(8);

    const eng = await getCertificationBySlug(db, 'info-processing-engineer');
    expect(eng).toMatchObject({
      name: '정보처리기사',
      organizer: '한국산업인력공단',
      grade: '기사',
      questionCount: 100,
      timeLimitMin: 150,
      passRule: { average: 60, perSubjectMin: 40 },
      officialUrl: 'https://www.q-net.or.kr',
      source: 'qnet',
    });
    expect(eng!.subjects.map((s) => s.name)).toEqual([
      '소프트웨어 설계',
      '소프트웨어 개발',
      '데이터베이스 구축',
      '프로그래밍 언어 활용',
      '정보시스템 구축관리',
    ]);
    expect(eng!.subjects.every((s) => s.questionCount === 20)).toBe(true);

    const sqld = await getCertificationBySlug(db, 'sqld');
    expect(sqld).toMatchObject({ organizer: '한국데이터산업진흥원', questionCount: 50, timeLimitMin: 90, source: 'manual' });
    expect(sqld!.subjects).toEqual([
      { name: '데이터 모델링의 이해', questionCount: 10 },
      { name: 'SQL 기본과 활용', questionCount: 40 },
    ]);
  });

  it('leaves unknown structured fields null and seeds no exam sessions', async () => {
    const linux = await getCertificationBySlug(db, 'linux-master-2');
    expect(linux).toMatchObject({ grade: null, subjects: [], questionCount: null, timeLimitMin: null, passRule: null });
    const count = await db.execute('SELECT COUNT(*) AS n FROM exam_sessions');
    expect(Number(count.rows[0].n)).toBe(0);
  });

  it('re-running the seed never overwrites an admin edit', async () => {
    await upsertCertification(db, {
      slug: 'sqld',
      name: 'SQLD (관리자 수정)',
      organizer: '한국데이터산업진흥원',
      subjects: [],
      source: 'manual',
      officialUrl: 'https://www.dataq.or.kr',
    });
    const inserted = await seedCertifications(db, new Date().toISOString());
    expect(inserted).toBe(0);
    expect((await getCertificationBySlug(db, 'sqld'))!.name).toBe('SQLD (관리자 수정)');
  });

  it('admin upsert inserts a new slug and updates an existing one, keeping created_at', async () => {
    const created = await upsertCertification(db, { slug: 'new-cert', name: '새 자격증', source: 'manual' }, '2026-12-01T00:00:00.000Z');
    expect(created.category).toBe('IT');
    const updated = await upsertCertification(
      db,
      { slug: 'new-cert', name: '새 자격증 2', source: 'manual', timeLimitMin: 60, officialUrl: 'https://example.com' },
      '2026-12-20T00:00:00.000Z',
    );
    expect(updated.name).toBe('새 자격증 2');
    expect(updated.timeLimitMin).toBe(60);
    expect(updated.createdAt).toBe('2026-12-01T00:00:00.000Z');
    expect(updated.updatedAt).toBe('2026-12-20T00:00:00.000Z');
    expect((await listCertifications(db)).filter((c) => c.slug === 'new-cert')).toHaveLength(1);
  });

  it('rejects invalid certification input with a Korean message', async () => {
    await expect(upsertCertification(db, { slug: 'Bad Slug', name: 'x', source: 'manual' })).rejects.toThrow('슬러그');
    await expect(upsertCertification(db, { slug: 'ok', name: '', source: 'manual' })).rejects.toThrow('자격증 이름');
    await expect(
      upsertCertification(db, { slug: 'ok2', name: 'x', source: 'manual', officialUrl: 'www.example.com' }),
    ).rejects.toThrow('http');
    await expect(upsertCertification(db, { slug: 'ok3', name: 'x', source: 'api' })).rejects.toThrow();
  });
});
