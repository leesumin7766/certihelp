// Q-Net (한국산업인력공단) 국가자격 시험일정 → exam_sessions rows. Pure functions only: the HTTP fetch lives in the web app
// (apps/web/lib/qnet-client.ts) and the database write in repo/sync.ts, so everything here is unit-tested without a network.
//
// Source: 공공데이터포털 "국가자격 시험일정 조회 서비스" (B490007/qualExamSchd), getQualExamSchdList.
// Only 국가기술자격 ('T') rows are used. 국가전문자격 ('S'), 과정평가형 ('C') and 일학습병행 ('W') rows have no
// qualification name in the feed, so they are ignored.

import { type RegWindow, type SessionStage } from './schema';
import { isIsoDate } from './date';

/** Where a person checks the Q-Net schedule by hand. Stored on synced rows; predicted rounds of Q-Net certifications link here. */
export const QNET_SOURCE_URL = 'https://www.q-net.or.kr/crf021.do?id=crf02101&gSite=Q&gId=';

/** One item of getQualExamSchdList, as the API returns it (every value is a string; dates are YYYYMMDD or ""). */
export interface QnetRawItem {
  implYy?: string | number;
  implSeq?: string | number;
  qualgbCd?: string;
  qualgbNm?: string;
  description?: string;
  docRegStartDt?: string;
  docRegEndDt?: string;
  docExamStartDt?: string;
  docExamEndDt?: string;
  docPassDt?: string;
  pracRegStartDt?: string;
  pracRegEndDt?: string;
  pracExamStartDt?: string;
  pracExamEndDt?: string;
  pracPassDt?: string;
}

/** One stage of one round, after parsing (a single item). */
export interface QnetStage {
  stage: Extract<SessionStage, 'written' | 'practical'>;
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  examEnd: string | null;
  resultDate: string | null;
}

export interface ParsedQnetItem {
  grade: string;
  year: number;
  round: number;
  /** 정기 회차 (rounds 1–4). 상시 rounds (5 and up) and round 0 are not regular. */
  regular: boolean;
  stages: QnetStage[];
}

/** A stage after merging duplicate items: the main window, plus any 추가 접수 windows. */
export interface MergedQnetStage extends QnetStage {
  extraRegWindows: RegWindow[];
}

/** A stage that the feed lists with different exam dates for the same round. It is not written (see mergeQnetDuplicates). */
export interface QnetStageConflict {
  stage: QnetStage['stage'];
  examStarts: string[];
}

export interface MergedQnetRound {
  grade: string;
  year: number;
  round: number;
  regular: boolean;
  stages: MergedQnetStage[];
  conflicts: QnetStageConflict[];
}

/** A row to write into exam_sessions for a certification (before the database assigns an id). */
export interface QnetSessionValue {
  certId: number;
  year: number;
  round: number;
  stage: SessionStage;
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  examEnd: string | null;
  resultDate: string | null;
  extraRegWindows: RegWindow[];
}

const DESCRIPTION = /국가기술자격\s+(\S+)\s+\((\d{4})년도\s+제(\d+)회\)/;

/** "20260801" → "2026-08-01". Empty, malformed or impossible dates (e.g. 20260230) → null. */
export function toIsoDate(value: string | undefined | null): string | null {
  const s = (value ?? '').trim();
  if (!/^\d{8}$/.test(s)) return null;
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return isIsoDate(iso) ? iso : null;
}

function text(value: unknown): string {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Parses one feed item. Returns null for anything that is not a 국가기술자격 round with a readable description and at
 * least one stage that has an exam start date. A stage is included only when its exam start date exists.
 */
export function parseQnetItem(item: QnetRawItem | null | undefined): ParsedQnetItem | null {
  if (!item || text(item.qualgbCd) !== 'T') return null;
  const m = DESCRIPTION.exec(text(item.description));
  if (!m) return null;
  const grade = m[1];
  const year = Number(m[2]);
  const round = Number(m[3]);
  if (!Number.isInteger(year) || !Number.isInteger(round)) return null;

  const stages: QnetStage[] = [];
  const written = stageOf('written', item.docRegStartDt, item.docRegEndDt, item.docExamStartDt, item.docExamEndDt, item.docPassDt);
  if (written) stages.push(written);
  const practical = stageOf(
    'practical',
    item.pracRegStartDt,
    item.pracRegEndDt,
    item.pracExamStartDt,
    item.pracExamEndDt,
    item.pracPassDt,
  );
  if (practical) stages.push(practical);
  if (stages.length === 0) return null;

  return { grade, year, round, regular: round >= 1 && round <= 4, stages };
}

function stageOf(
  stage: QnetStage['stage'],
  regStart: string | undefined,
  regEnd: string | undefined,
  examStart: string | undefined,
  examEnd: string | undefined,
  resultDate: string | undefined,
): QnetStage | null {
  const exam = toIsoDate(examStart);
  if (!exam) return null;
  return {
    stage,
    regStart: toIsoDate(regStart),
    regEnd: toIsoDate(regEnd),
    examStart: exam,
    examEnd: toIsoDate(examEnd),
    resultDate: toIsoDate(resultDate),
  };
}

/**
 * Merges items that describe the same round (grade, year, round). The feed lists some rounds twice: the second entry is
 * an additional registration window (추가 접수). Per stage, the EARLIEST registration window becomes regStart/regEnd, the
 * later ones go to extraRegWindows (duplicates removed). Exam and result dates come from the first entry.
 *
 * Safety rule: when the entries of one stage disagree on the exam start date, they are not the same session (the feed
 * has such cases, e.g. 기능사 제4회 with a Feb–Mar and an Aug–Dec schedule). Mixing their registration and exam dates would
 * publish wrong dates, so that stage is left out and reported in `conflicts`.
 * Output order follows the first appearance of each round.
 */
export function mergeQnetDuplicates(parsed: ParsedQnetItem[]): MergedQnetRound[] {
  const rounds = new Map<string, { first: ParsedQnetItem; items: ParsedQnetItem[] }>();
  for (const p of parsed) {
    const key = `${p.grade}|${p.year}|${p.round}`;
    const entry = rounds.get(key);
    if (entry) entry.items.push(p);
    else rounds.set(key, { first: p, items: [p] });
  }

  return [...rounds.values()].map(({ first, items }) => {
    const stageNames: QnetStage['stage'][] = ['written', 'practical'];
    const stages: MergedQnetStage[] = [];
    const conflicts: QnetStageConflict[] = [];
    for (const name of stageNames) {
      const forStage = items.flatMap((it) => it.stages.filter((s) => s.stage === name));
      if (forStage.length === 0) continue;
      const examStarts = [...new Set(forStage.map((s) => s.examStart))].sort();
      if (examStarts.length > 1) {
        conflicts.push({ stage: name, examStarts });
        continue;
      }
      const base = forStage[0];
      const windows = uniqueWindows(
        forStage
          .filter((s): s is QnetStage & { regStart: string; regEnd: string } => !!s.regStart && !!s.regEnd)
          .map((s) => ({ start: s.regStart, end: s.regEnd })),
      );
      const main = windows[0] ?? null;
      stages.push({
        stage: name,
        regStart: main?.start ?? null,
        regEnd: main?.end ?? null,
        examStart: base.examStart,
        examEnd: base.examEnd,
        resultDate: base.resultDate,
        extraRegWindows: windows.slice(1),
      });
    }
    return { grade: first.grade, year: first.year, round: first.round, regular: first.regular, stages, conflicts };
  });
}

/** Sorts by start date and drops exact duplicates. */
function uniqueWindows(windows: RegWindow[]): RegWindow[] {
  const seen = new Set<string>();
  const out: RegWindow[] = [];
  for (const w of [...windows].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))) {
    const k = `${w.start}|${w.end}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

/** The Q-Net grade key of a certification: 'T:' + the grade name as the feed spells it, e.g. 'T:기사'. */
export function qnetGradeKey(grade: string): string {
  return `T:${grade}`;
}

/**
 * Maps merged rounds to certification sessions. `certsBySourceCode` maps a source code (e.g. 'T:기사') to the id of a
 * certification with source 'qnet'. Only regular rounds are mapped; rounds of grades with no certification are dropped.
 */
export function mapToSessions(rounds: MergedQnetRound[], certsBySourceCode: Map<string, number>): QnetSessionValue[] {
  const out: QnetSessionValue[] = [];
  for (const r of rounds) {
    if (!r.regular) continue;
    const certId = certsBySourceCode.get(qnetGradeKey(r.grade));
    if (certId === undefined) continue;
    for (const s of r.stages) {
      out.push({
        certId,
        year: r.year,
        round: r.round,
        stage: s.stage,
        regStart: s.regStart,
        regEnd: s.regEnd,
        examStart: s.examStart,
        examEnd: s.examEnd,
        resultDate: s.resultDate,
        extraRegWindows: s.extraRegWindows,
      });
    }
  }
  return out;
}
