import { type Db } from '../db';
import { type Certification, type CertSource, type CertSubject, type PassRule, CertificationInput } from '../schema';
import { all, get, nowIso, parseOrThrow } from './util';

interface CertRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  organizer: string | null;
  grade: string | null;
  subjects: string;
  question_count: number | null;
  time_limit_min: number | null;
  pass_rule: string | null;
  official_url: string | null;
  source: string;
  source_code: string | null;
  created_at: string;
  updated_at: string;
}

const CERT_COLUMNS = `id, slug, name, category, organizer, grade, subjects, question_count, time_limit_min, pass_rule,
  official_url, source, source_code, created_at, updated_at`;

export function toCertification(r: CertRow): Certification {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    category: r.category,
    organizer: r.organizer,
    grade: r.grade,
    subjects: JSON.parse(r.subjects) as CertSubject[],
    questionCount: r.question_count,
    timeLimitMin: r.time_limit_min,
    passRule: r.pass_rule ? (JSON.parse(r.pass_rule) as PassRule) : null,
    officialUrl: r.official_url,
    source: r.source as CertSource,
    sourceCode: r.source_code,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Public catalog (no login needed). Ordered by name. */
export async function listCertifications(db: Db, opts: { category?: string } = {}): Promise<Certification[]> {
  const rows = opts.category
    ? await all<CertRow>(db, `SELECT ${CERT_COLUMNS} FROM certifications WHERE category = ? ORDER BY name`, opts.category)
    : await all<CertRow>(db, `SELECT ${CERT_COLUMNS} FROM certifications ORDER BY name`);
  return rows.map(toCertification);
}

export async function getCertificationBySlug(db: Db, slug: string): Promise<Certification | null> {
  const r = await get<CertRow>(db, `SELECT ${CERT_COLUMNS} FROM certifications WHERE slug = ?`, slug);
  return r ? toCertification(r) : null;
}

export async function getCertificationById(db: Db, id: number): Promise<Certification | null> {
  const r = await get<CertRow>(db, `SELECT ${CERT_COLUMNS} FROM certifications WHERE id = ?`, id);
  return r ? toCertification(r) : null;
}

/**
 * Admin: creates the certification, or updates the one with the same slug (the slug is the key). created_at is kept
 * on update. Throws a Korean message when the input is invalid.
 */
export async function upsertCertification(db: Db, input: unknown, now: string = nowIso()): Promise<Certification> {
  const v = parseOrThrow(CertificationInput, input);
  const res = await db.execute({
    sql: `INSERT INTO certifications
            (slug, name, category, organizer, grade, subjects, question_count, time_limit_min, pass_rule,
             official_url, source, source_code, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(slug) DO UPDATE SET
            name = excluded.name, category = excluded.category, organizer = excluded.organizer,
            grade = excluded.grade, subjects = excluded.subjects, question_count = excluded.question_count,
            time_limit_min = excluded.time_limit_min, pass_rule = excluded.pass_rule,
            official_url = excluded.official_url, source = excluded.source, source_code = excluded.source_code,
            updated_at = excluded.updated_at
          RETURNING ${CERT_COLUMNS}`,
    args: [
      v.slug,
      v.name,
      v.category,
      v.organizer,
      v.grade,
      JSON.stringify(v.subjects),
      v.questionCount,
      v.timeLimitMin,
      v.passRule ? JSON.stringify(v.passRule) : null,
      v.officialUrl,
      v.source,
      v.sourceCode,
      now,
      now,
    ],
  });
  return toCertification(res.rows[0] as unknown as CertRow);
}
