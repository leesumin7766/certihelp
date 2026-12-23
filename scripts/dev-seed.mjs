#!/usr/bin/env node
// Local development data for checking the UI: demo exam sessions (relative to today, Seoul time) and,
// optionally, an admin role for one account. Local file databases only — it refuses Turso/remote URLs.
//
//   npm run dev:seed                         demo sessions
//   npm run dev:seed -- --admin you@mail.com demo sessions + make that account an admin
//   npm run dev:seed -- --clean              remove the demo sessions
//
// Demo sessions use rounds 901+ and the source URL https://example.com/certihelp-demo so they are easy to spot.
import { createClient } from '@libsql/client';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEMO_URL = 'https://example.com/certihelp-demo';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const adminEmail = args.includes('--admin') ? args[args.indexOf('--admin') + 1] : undefined;
const clean = args.includes('--clean');

const url = process.env.CERTIHELP_DB_URL?.trim() || pathToFileURL(resolve(repoRoot, 'data/certihelp.db')).href;
if (!url.startsWith('file:')) {
  console.error(`로컬 파일 DB에서만 실행할 수 있습니다. 지금 DB: ${url}`);
  process.exit(1);
}
const file = fileURLToPath(url.startsWith('file://') ? url : pathToFileURL(url.slice(5)).href);
if (!existsSync(file)) {
  console.error('DB 파일이 아직 없습니다. 먼저 `npm run dev`를 실행하고 브라우저에서 http://localhost:3000 을 한 번 연 뒤 다시 실행하세요.');
  process.exit(1);
}

const db = createClient({ url, intMode: 'number' });
const tables = (await db.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map((r) => r.name);
if (!tables.includes('exam_sessions')) {
  console.error('DB가 최신 구조가 아닙니다. `npm run dev`를 실행하고 http://localhost:3000 을 한 번 연 뒤 다시 실행하세요.');
  process.exit(1);
}

if (clean) {
  const r = await db.execute({ sql: 'DELETE FROM exam_sessions WHERE source_url = ?', args: [DEMO_URL] });
  console.log(`예시 일정 ${r.rowsAffected}개를 지웠습니다.`);
  process.exit(0);
}

// Today in Seoul as YYYY-MM-DD, and day offsets from it.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const day = (offset) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const year = Number(today.slice(0, 4));

// [slug, round, stage, regStart, regEnd, examStart, resultDate] — one of each registration state.
const demo = [
  ['sqld', 901, 'single', -3, 6, 34, 48], // 접수 중
  ['info-processing-engineer', 902, 'written', -1, 2, 30, 45], // 접수 중, 마감 임박
  ['adsp', 903, 'single', 4, 21, 58, 72], // 접수 예정
  ['linux-master-2', 904, 'single', 12, 18, 45, 60], // 접수 예정
  ['computer-specialist-1', 905, 'single', -20, -10, 5, 20], // 접수 마감, 시험 임박
];

let added = 0;
for (const [slug, round, stage, rs, re, ex, rd] of demo) {
  const cert = (await db.execute({ sql: 'SELECT id FROM certifications WHERE slug = ?', args: [slug] })).rows[0];
  if (!cert) continue;
  const r = await db.execute({
    sql: `INSERT OR IGNORE INTO exam_sessions
            (cert_id, year, round, stage, reg_start, reg_end, exam_start, exam_end, result_date, source, source_url, checked_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 'manual', ?, ?)`,
    args: [cert.id, year, round, stage, day(rs), day(re), day(ex), day(rd), DEMO_URL, today],
  });
  added += r.rowsAffected;
}
console.log(`예시 일정 ${added}개를 추가했습니다 (이미 있으면 건너뜀). 기준일: ${today}`);

if (adminEmail) {
  const r = await db.execute({ sql: `UPDATE "user" SET role = 'admin' WHERE lower(email) = lower(?)`, args: [adminEmail] });
  console.log(
    r.rowsAffected
      ? `${adminEmail} 계정을 관리자로 바꿨습니다. 로그아웃 후 다시 로그인하세요.`
      : `${adminEmail} 계정이 없습니다. 먼저 http://localhost:3000/sign-up 에서 가입한 뒤 다시 실행하세요.`,
  );
}
