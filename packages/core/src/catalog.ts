import type { Conn } from './db';

/**
 * IT certification catalog seeded by migration v7. Only facts the operator is sure of: structured fields that are
 * not known are null, and the admin page fills them in. Existing rows are never overwritten (ON CONFLICT DO NOTHING),
 * so admin edits survive. No exam sessions are seeded: wrong dates are worse than none.
 */
export interface CatalogSeed {
  slug: string;
  name: string;
  category: string;
  organizer: string;
  grade: string | null;
  subjects: { name: string; questionCount: number | null }[];
  questionCount: number | null;
  timeLimitMin: number | null;
  passRule: { average: number; perSubjectMin: number } | null;
  officialUrl: string | null;
  source: 'qnet' | 'manual';
  /** Q-Net grade key for the schedule sync, e.g. 'T:기사' (see qnet.ts). Null when the sync does not cover it. */
  sourceCode?: string | null;
}

const PASS_60_40 = { average: 60, perSubjectMin: 40 };

export const CERTIFICATION_CATALOG: CatalogSeed[] = [
  {
    slug: 'info-processing-engineer',
    name: '정보처리기사',
    category: 'IT',
    organizer: '한국산업인력공단',
    grade: '기사',
    subjects: [
      { name: '소프트웨어 설계', questionCount: 20 },
      { name: '소프트웨어 개발', questionCount: 20 },
      { name: '데이터베이스 구축', questionCount: 20 },
      { name: '프로그래밍 언어 활용', questionCount: 20 },
      { name: '정보시스템 구축관리', questionCount: 20 },
    ],
    questionCount: 100,
    timeLimitMin: 150,
    passRule: PASS_60_40,
    officialUrl: 'https://www.q-net.or.kr',
    source: 'qnet',
    sourceCode: 'T:기사',
  },
  {
    slug: 'info-processing-industrial-engineer',
    name: '정보처리산업기사',
    category: 'IT',
    organizer: '한국산업인력공단',
    grade: '산업기사',
    subjects: [],
    questionCount: null,
    timeLimitMin: null,
    passRule: null,
    officialUrl: 'https://www.q-net.or.kr',
    source: 'qnet',
    sourceCode: 'T:산업기사',
  },
  {
    slug: 'info-processing-craftsman',
    name: '정보처리기능사',
    category: 'IT',
    organizer: '한국산업인력공단',
    grade: '기능사',
    subjects: [],
    questionCount: null,
    timeLimitMin: null,
    passRule: null,
    officialUrl: 'https://www.q-net.or.kr',
    source: 'qnet',
    // Not synced: the feed numbers 기능사 상시 rounds like 정기 ones and lists rounds 1–4 twice with different
    // exam dates, so the 정보처리기능사 schedule cannot be told apart. Entered by an admin instead.
    sourceCode: null,
  },
  {
    slug: 'sqld',
    name: 'SQLD (SQL 개발자)',
    category: 'IT',
    organizer: '한국데이터산업진흥원',
    grade: null,
    subjects: [
      { name: '데이터 모델링의 이해', questionCount: 10 },
      { name: 'SQL 기본과 활용', questionCount: 40 },
    ],
    questionCount: 50,
    timeLimitMin: 90,
    passRule: PASS_60_40,
    officialUrl: 'https://www.dataq.or.kr',
    source: 'manual',
  },
  {
    slug: 'adsp',
    name: 'ADsP (데이터분석 준전문가)',
    category: 'IT',
    organizer: '한국데이터산업진흥원',
    grade: null,
    subjects: [
      { name: '데이터 이해', questionCount: 10 },
      { name: '데이터 분석 기획', questionCount: 10 },
      { name: '데이터 분석', questionCount: 30 },
    ],
    questionCount: 50,
    timeLimitMin: 90,
    passRule: PASS_60_40,
    officialUrl: 'https://www.dataq.or.kr',
    source: 'manual',
  },
  {
    slug: 'linux-master-2',
    name: '리눅스마스터 2급',
    category: 'IT',
    organizer: '한국정보통신진흥협회(KAIT)',
    grade: null,
    subjects: [],
    questionCount: null,
    timeLimitMin: null,
    passRule: null,
    officialUrl: 'https://www.ihd.or.kr',
    source: 'manual',
  },
  {
    slug: 'info-security-engineer',
    name: '정보보안기사',
    category: 'IT',
    organizer: '한국인터넷진흥원(KISA)',
    grade: null,
    subjects: [],
    questionCount: null,
    timeLimitMin: null,
    passRule: null,
    officialUrl: 'https://www.kisq.or.kr',
    source: 'manual',
  },
  {
    slug: 'computer-specialist-1',
    name: '컴퓨터활용능력 1급',
    category: 'IT',
    organizer: '대한상공회의소',
    grade: null,
    subjects: [],
    questionCount: null,
    timeLimitMin: null,
    passRule: null,
    officialUrl: 'https://license.korcham.net',
    source: 'manual',
  },
];

/** Inserts the catalog rows whose slug is missing. Existing rows (and admin edits to them) are left alone. */
export async function seedCertifications(db: Conn, now: string): Promise<number> {
  let inserted = 0;
  for (const c of CERTIFICATION_CATALOG) {
    const res = await db.execute({
      sql: `INSERT INTO certifications
              (slug, name, category, organizer, grade, subjects, question_count, time_limit_min, pass_rule,
               official_url, source, source_code, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(slug) DO NOTHING`,
      args: [
        c.slug,
        c.name,
        c.category,
        c.organizer,
        c.grade,
        JSON.stringify(c.subjects),
        c.questionCount,
        c.timeLimitMin,
        c.passRule ? JSON.stringify(c.passRule) : null,
        c.officialUrl,
        c.source,
        c.sourceCode ?? null,
        now,
        now,
      ],
    });
    inserted += Number(res.rowsAffected);
  }
  return inserted;
}
