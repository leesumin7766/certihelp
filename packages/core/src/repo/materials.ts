import type { Db } from '../db';
import type { Material } from '../schema';
import { withTx } from '../db';
import { all, assertExam, nowIso } from './util';

const CHUNK_CHARS = 800;

/** Splits on blank lines; packs paragraphs up to ~800 chars; oversize paragraphs are hard-split. */
export function chunkText(content: string): string[] {
  const paragraphs = content
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];
  let buf = '';
  const flush = () => {
    if (buf) chunks.push(buf);
    buf = '';
  };

  for (const p of paragraphs) {
    const cps = Array.from(p);
    if (cps.length > CHUNK_CHARS) {
      flush();
      for (let i = 0; i < cps.length; i += CHUNK_CHARS) chunks.push(cps.slice(i, i + CHUNK_CHARS).join(''));
      continue;
    }
    if (buf && Array.from(buf).length + 2 + cps.length > CHUNK_CHARS) flush();
    buf = buf ? `${buf}\n\n${p}` : p;
  }
  flush();
  return chunks;
}

interface MaterialRow {
  id: number;
  exam_id: number;
  title: string;
  created_at: string;
}

function toMaterial(r: MaterialRow): Material {
  return { id: r.id, examId: r.exam_id, title: r.title, createdAt: r.created_at };
}

export async function addMaterial(
  db: Db,
  userId: string,
  examId: number,
  title: string,
  content: string,
): Promise<{ material: Material; chunks: number }> {
  await assertExam(db, userId, examId);
  const t = title.trim();
  if (!t) throw new Error('title is required');
  const createdAt = nowIso();
  const pieces = chunkText(content);
  const materialId = await withTx(db, async (tx) => {
    const res = await tx.execute({
      sql: 'INSERT INTO materials (exam_id, title, content, created_at) VALUES (?, ?, ?, ?) RETURNING id',
      args: [examId, t, content, createdAt],
    });
    const id = Number(res.rows[0].id);
    if (pieces.length > 0) {
      await tx.batch(
        pieces.map((c, seq) => ({
          sql: 'INSERT INTO material_chunks (material_id, exam_id, seq, content) VALUES (?, ?, ?, ?)',
          args: [id, examId, seq, c],
        })),
      );
      // FTS rowid = chunk id, so the index row is copied from the chunks just inserted.
      await tx.execute({
        sql: `INSERT INTO materials_fts (rowid, content, material_id, exam_id)
              SELECT id, content, material_id, exam_id FROM material_chunks WHERE material_id = ?`,
        args: [id],
      });
    }
    return id;
  });
  return {
    material: { id: materialId, examId, title: t, createdAt },
    chunks: pieces.length,
  };
}

function makeSnippet(content: string, query: string, size = 200): string {
  const idx = content.toLowerCase().indexOf(query.toLowerCase());
  const start = idx > 60 ? idx - 60 : 0;
  return content.slice(start, start + size);
}

interface ChunkMatch {
  content: string;
  material_id: number;
  title: string;
}

/**
 * Chunks of one exam that contain `q` (full content, not snippets). FTS5 trigram handles Korean
 * substrings; queries shorter than 3 characters (trigram minimum) fall back to LIKE on chunks.
 */
async function matchChunks(db: Db, examId: number, q: string, limit: number): Promise<ChunkMatch[]> {
  if (Array.from(q).length >= 3) {
    const phrase = `"${q.replace(/"/g, '""')}"`;
    return all<ChunkMatch>(
      db,
      `SELECT materials_fts.content AS content, materials_fts.material_id AS material_id, m.title AS title
         FROM materials_fts
         JOIN materials m ON m.id = materials_fts.material_id
        WHERE materials_fts MATCH ? AND materials_fts.exam_id = ?
        ORDER BY materials_fts.rank
        LIMIT ?`,
      phrase,
      examId,
      limit,
    );
  }

  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  return all<ChunkMatch>(
    db,
    `SELECT c.content AS content, c.material_id AS material_id, m.title AS title
       FROM material_chunks c
       JOIN materials m ON m.id = c.material_id
      WHERE c.exam_id = ? AND c.content LIKE ? ESCAPE '\\'
      ORDER BY c.material_id, c.seq
      LIMIT ?`,
    examId,
    like,
    limit,
  );
}

/**
 * Keyword search within one exam's materials, returning short snippets around the match.
 */
export async function searchMaterials(
  db: Db,
  userId: string,
  examId: number,
  query: string,
  limit = 5,
): Promise<{ materialId: number; title: string; snippet: string }[]> {
  await assertExam(db, userId, examId);
  const q = query.trim();
  if (!q) return [];
  return (await matchChunks(db, examId, q, limit)).map((r) => ({
    materialId: r.material_id,
    title: r.title,
    snippet: makeSnippet(r.content, q),
  }));
}

export interface MaterialChunk {
  materialId: number;
  title: string;
  content: string;
}

/**
 * Full chunk texts of one exam's materials.
 * - With `query`: chunks that match it (same matching as searchMaterials). May be empty.
 * - Without `query` (or blank): every chunk of the exam, ordered by material then chunk sequence.
 * Callers decide the fallback when a query finds nothing.
 */
export async function getMaterialChunks(
  db: Db,
  userId: string,
  examId: number,
  opts: { query?: string; limit?: number } = {},
): Promise<MaterialChunk[]> {
  await assertExam(db, userId, examId);
  const limit = opts.limit ?? 200;
  const q = opts.query?.trim() ?? '';
  const rows = q
    ? await matchChunks(db, examId, q, limit)
    : await all<ChunkMatch>(
        db,
        `SELECT c.content AS content, c.material_id AS material_id, m.title AS title
           FROM material_chunks c
           JOIN materials m ON m.id = c.material_id
          WHERE c.exam_id = ?
          ORDER BY c.material_id, c.seq
          LIMIT ?`,
        examId,
        limit,
      );
  return rows.map((r) => ({ materialId: r.material_id, title: r.title, content: r.content }));
}

export async function listMaterials(db: Db, userId: string, examId: number): Promise<Material[]> {
  await assertExam(db, userId, examId);
  return (
    await all<MaterialRow>(
      db,
      'SELECT id, exam_id, title, created_at FROM materials WHERE exam_id = ? ORDER BY id',
      examId,
    )
  ).map(toMaterial);
}
