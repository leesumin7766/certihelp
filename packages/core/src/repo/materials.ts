import type { Db } from '../db';
import type { Material } from '../schema';
import { all, assertExam, nowIso, tx } from './util';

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

export function addMaterial(
  db: Db,
  examId: number,
  title: string,
  content: string,
): { material: Material; chunks: number } {
  assertExam(db, examId);
  const t = title.trim();
  if (!t) throw new Error('title is required');
  return tx(db, () => {
    const createdAt = nowIso();
    const res = db
      .prepare('INSERT INTO materials (exam_id, title, content, created_at) VALUES (?, ?, ?, ?)')
      .run(examId, t, content, createdAt);
    const materialId = Number(res.lastInsertRowid);
    const chunks = chunkText(content);
    const insChunk = db.prepare(
      'INSERT INTO material_chunks (material_id, exam_id, seq, content) VALUES (?, ?, ?, ?)',
    );
    const insFts = db.prepare('INSERT INTO materials_fts (rowid, content, material_id, exam_id) VALUES (?, ?, ?, ?)');
    chunks.forEach((c, seq) => {
      const r = insChunk.run(materialId, examId, seq, c);
      insFts.run(Number(r.lastInsertRowid), c, materialId, examId);
    });
    return {
      material: { id: materialId, examId, title: t, createdAt },
      chunks: chunks.length,
    };
  });
}

function makeSnippet(content: string, query: string, size = 200): string {
  const idx = content.toLowerCase().indexOf(query.toLowerCase());
  const start = idx > 60 ? idx - 60 : 0;
  return content.slice(start, start + size);
}

/**
 * Keyword search within one exam's materials. FTS5 trigram handles Korean substrings;
 * queries shorter than 3 characters (trigram minimum) fall back to LIKE on chunks.
 */
export function searchMaterials(
  db: Db,
  examId: number,
  query: string,
  limit = 5,
): { materialId: number; title: string; snippet: string }[] {
  const q = query.trim();
  if (!q) return [];

  if (Array.from(q).length >= 3) {
    const phrase = `"${q.replace(/"/g, '""')}"`;
    const rows = all<{ content: string; material_id: number; title: string }>(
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
    return rows.map((r) => ({ materialId: r.material_id, title: r.title, snippet: makeSnippet(r.content, q) }));
  }

  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const rows = all<{ content: string; material_id: number; title: string }>(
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
  return rows.map((r) => ({ materialId: r.material_id, title: r.title, snippet: makeSnippet(r.content, q) }));
}

export function listMaterials(db: Db, examId: number): Material[] {
  return all<MaterialRow>(
    db,
    'SELECT id, exam_id, title, created_at FROM materials WHERE exam_id = ? ORDER BY id',
    examId,
  ).map(toMaterial);
}
