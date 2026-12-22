import type { McpServer, ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  type Db,
  type Question,
  addMaterial,
  countBySubject,
  createExam,
  getExam,
  getSubjectStats,
  getWrongAnswers,
  listExams,
  listQuestions,
  saveQuestions,
  saveSummary,
  searchMaterials,
} from '@certihelp/core';

export const SERVER_VERSION = '0.1.0';

// ---------- result helpers ----------

type ToolResult = {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

/** Error with a user-facing (Korean) message; returned as isError: true, never thrown out of a handler. */
class ToolError extends Error {}

function ok(data: Record<string, unknown>): ToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function fail(message: string): ToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Resolves the Better Auth user id of a tool call. The stdio server returns a fixed id; the web route reads the bearer token. */
export type UserIdResolver = (ctx: ServerContext) => string;

/**
 * Wraps a tool handler: resolves the caller's user id for this call and turns any thrown error into an isError result.
 */
function safe<A>(
  getUserId: UserIdResolver,
  fn: (args: A, userId: string) => Promise<ToolResult>,
): (args: A, ctx: ServerContext) => Promise<ToolResult> {
  return async (args: A, ctx: ServerContext) => {
    try {
      return await fn(args, getUserId(ctx));
    } catch (err) {
      if (err instanceof ToolError) return fail(err.message);
      const detail = err instanceof Error ? err.message : String(err);
      return fail(`처리 중 오류가 발생했습니다: ${detail}`);
    }
  };
}

async function requireExam(db: Db, userId: string, examId: number): Promise<void> {
  if (!(await getExam(db, userId, examId))) {
    throw new ToolError(`시험을 찾을 수 없습니다 (exam_id=${examId}). list_exams로 확인하세요.`);
  }
}

// ---------- views (snake_case for AI clients) ----------

async function examView(db: Db, userId: string, e: NonNullable<Awaited<ReturnType<typeof getExam>>>) {
  const questionCount = (await countBySubject(db, userId, e.id)).reduce((sum, s) => sum + s.count, 0);
  return {
    id: e.id,
    name: e.name,
    description: e.description,
    subjects: e.subjects,
    time_limit_min: e.timeLimitMin,
    pass_score: e.passScore,
    question_count: questionCount,
    created_at: e.createdAt,
  };
}

function choiceText(q: Question, index: unknown): string | null {
  if (q.type !== 'multiple_choice' || typeof index !== 'number') return typeof index === 'string' ? index : null;
  return q.choices[index] ?? null;
}

function questionView(q: Question) {
  return {
    id: q.id,
    /** 'shared': the certification's published bank (read-only here); 'personal': this study space's own question. */
    source: q.source,
    subject: q.subject,
    type: q.type,
    difficulty: q.difficulty,
    question: q.question,
    choices: q.choices,
    answer: q.answer,
    answer_text: choiceText(q, q.answer),
    explanation: q.explanation,
    source_ref: q.sourceRef,
    created_by: q.createdBy,
    created_at: q.createdAt,
  };
}

// ---------- question JSON format (shared by the tool and prompts) ----------

const QUESTION_FORMAT_KO = `문항 JSON 형식:
{
  "subject": "과목명 (필수)",
  "type": "multiple_choice" | "short_answer" (필수),
  "question": "문제 본문 (필수, 비어 있으면 안 됨)",
  "choices": ["보기1", "보기2", ...] (객관식은 2~6개 필수, 주관식은 [] 또는 생략),
  "answer": 객관식이면 정답 보기의 0부터 시작하는 index 정수 (예: 두 번째 보기가 정답이면 1), 주관식이면 정답 문자열 (비어 있으면 안 됨),
  "explanation": "해설 (권장)",
  "difficulty": "easy" | "medium" | "hard" (생략 시 medium),
  "source_ref": "근거 자료 제목 등 (선택)"
}`;

// ---------- instructions ----------

export const SERVER_INSTRUCTIONS = `CertiHelp: 자격증·시험 문제 은행 서버입니다. 사용자의 시험 자료로 문제와 요약본을 만들고 웹 앱(풀이·오답노트)에서 쓸 수 있게 저장합니다.

표준 작업 흐름:
1. list_exams로 기존 시험을 확인하고, 없으면 create_exam으로 시험을 만듭니다.
2. 사용자가 준 자료 텍스트는 add_material(exam_id, title, content)로 저장합니다.
3. search_materials로 자료에서 근거(키워드 검색)를 찾습니다. 자료에 없는 내용으로 문제를 만들지 않습니다.
4. 근거를 바탕으로 문제를 작성합니다. 문항 형식은 save_questions 도구 설명을 따릅니다.
5. save_questions로 일괄 저장합니다. 응답의 rejected 목록(index와 사유)을 보고, 해당 문항만 고쳐서 다시 save_questions로 저장합니다. rejected가 없을 때까지 반복합니다.
6. 통계와 오답 분석: get_stats(과목별 정답률), get_wrong_answers(최근 오답 목록, 유사 문제 생성용), list_questions(문제 확인).
7. 요약본은 마크다운으로 작성해 save_summary로 저장합니다 (웹에서 PDF로 내려받을 수 있습니다).

프롬프트 generate_questions(문제 생성), make_summary(요약본 생성)를 사용할 수도 있습니다.`;

// ---------- server ----------

/**
 * Registers the 9 tools and 2 prompts on an MCP server. Shared by the stdio server (fixed user) and the web
 * route (user from the OAuth bearer token). `db` is the shared libSQL client; every call is scoped to getUserId(ctx).
 */
export function registerCertihelp(server: McpServer, db: Db, getUserId: UserIdResolver): void {
  const examId = z.coerce.number().int().positive().describe('시험 id (list_exams로 확인)');

  // ---- exams ----

  server.registerTool(
    'list_exams',
    {
      title: '시험 목록',
      description: '등록된 시험 목록을 반환합니다 (id, 이름, 과목, 제한시간, 합격점수, 문제 수). List all registered exams.',
      inputSchema: {},
    },
    safe(getUserId, async (_args, userId) => {
      const exams = await Promise.all((await listExams(db, userId)).map((e) => examView(db, userId, e)));
      return ok({ count: exams.length, exams });
    }),
  );

  server.registerTool(
    'create_exam',
    {
      title: '시험 등록',
      description:
        '새 시험을 등록합니다. 이름, 과목 목록, 제한시간(분), 합격점수(0~100)를 지정합니다. Create a new exam.',
      inputSchema: {
        name: z.string().min(1).max(100).describe('시험 이름 (예: 정보처리기사 필기)'),
        description: z.string().optional().describe('시험 설명 (선택)'),
        subjects: z.array(z.string().min(1)).optional().describe('과목 이름 목록 (예: ["데이터베이스", "운영체제"])'),
        time_limit_min: z.coerce.number().int().positive().optional().describe('제한시간(분), 기본 60'),
        pass_score: z.coerce.number().int().min(0).max(100).optional().describe('합격점수(0~100), 기본 60'),
      },
    },
    safe(getUserId, async (args, userId) => {
      const exam = await createExam(db, userId, {
        name: args.name,
        description: args.description,
        subjects: args.subjects,
        timeLimitMin: args.time_limit_min,
        passScore: args.pass_score,
      });
      return ok({ message: '시험을 등록했습니다.', exam: await examView(db, userId, exam) });
    }),
  );

  // ---- materials ----

  server.registerTool(
    'add_material',
    {
      title: '시험 자료 추가',
      description:
        '시험 자료(텍스트)를 저장하고 검색용으로 청크 분할합니다. PDF 등은 먼저 텍스트로 옮겨서 content에 넣으세요. Save study material text for an exam and index it for search.',
      inputSchema: {
        exam_id: examId,
        title: z.string().min(1).describe('자료 제목 (예: 3장 정규화 강의노트)'),
        content: z.string().min(1).describe('자료 본문 텍스트'),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const { material, chunks } = await addMaterial(db, userId, args.exam_id, args.title, args.content);
      return ok({
        message: '자료를 저장했습니다. search_materials로 검색할 수 있습니다.',
        material: { id: material.id, exam_id: material.examId, title: material.title, created_at: material.createdAt },
        chunks,
      });
    }),
  );

  server.registerTool(
    'search_materials',
    {
      title: '자료 검색',
      description:
        '시험 자료를 키워드로 검색합니다(FTS5 trigram). 문제 작성 전에 근거 문단을 찾을 때 사용합니다. 3글자 이상이면 정확 검색, 2글자 이하는 부분 일치로 검색합니다. Keyword search within one exam\'s materials.',
      inputSchema: {
        exam_id: examId,
        query: z.string().min(1).describe('검색 키워드 (예: 정규화, 트랜잭션)'),
        limit: z.coerce.number().int().min(1).max(20).optional().describe('최대 결과 수, 기본 5'),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const results = (await searchMaterials(db, userId, args.exam_id, args.query, args.limit ?? 5)).map((r) => ({
        material_id: r.materialId,
        title: r.title,
        snippet: r.snippet,
      }));
      return ok({
        query: args.query,
        count: results.length,
        message: results.length ? undefined : '검색 결과가 없습니다. 다른 키워드로 다시 검색하거나 자료를 추가하세요.',
        results,
      });
    }),
  );

  // ---- questions ----

  server.registerTool(
    'save_questions',
    {
      title: '문제 일괄 저장',
      description:
        `생성한 문제를 시험에 일괄 저장합니다. 서버가 항목마다 스키마를 검증해, 유효한 문항은 저장하고 잘못된 문항은 index와 사유를 담은 rejected 목록으로 돌려줍니다. rejected 문항만 고쳐서 다시 호출하세요.\n\n${QUESTION_FORMAT_KO}\n\nSave generated questions in bulk. Invalid items are rejected per item with a reason; valid ones are still saved.`,
      inputSchema: {
        exam_id: examId,
        questions: z
          .array(z.any())
          .min(1)
          .describe(
            `문제 객체 배열. 각 항목은 다음 형식이어야 합니다:\n${QUESTION_FORMAT_KO}\n예: {"subject":"데이터베이스","type":"multiple_choice","question":"정규형 설명으로 옳은 것은?","choices":["1NF","2NF","3NF"],"answer":2,"explanation":"...","difficulty":"medium","source_ref":"3장"}`,
          ),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const { saved, rejected } = await saveQuestions(db, userId, args.exam_id, args.questions, 'mcp');
      const total = (await countBySubject(db, userId, args.exam_id)).reduce((sum, s) => sum + s.count, 0);
      const message =
        rejected.length === 0
          ? `${saved.length}개 문제를 저장했습니다.`
          : `${saved.length}개 저장, ${rejected.length}개 거절되었습니다. rejected의 index별 사유를 보고 해당 문항만 수정한 뒤 save_questions로 다시 저장하세요.`;
      return ok({
        saved: saved.length,
        saved_ids: saved.map((q) => q.id),
        rejected,
        total_questions_in_exam: total,
        message,
      });
    }),
  );

  server.registerTool(
    'list_questions',
    {
      title: '문제 목록',
      description:
        '시험의 문제를 조회합니다 (정답과 해설 포함). 공용 문제은행(source: shared)과 이 시험의 문제(source: personal)를 함께 보여 줍니다. 과목으로 필터링할 수 있고, 과목별 문제 수도 함께 반환합니다. List questions of an exam (shared bank and personal), optionally filtered by subject.',
      inputSchema: {
        exam_id: examId,
        subject: z.string().optional().describe('과목 이름 (선택)'),
        limit: z.coerce.number().int().min(1).max(200).optional().describe('최대 개수, 기본 50'),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const questions = await listQuestions(db, userId, args.exam_id, { subject: args.subject, limit: args.limit ?? 50 });
      const by_subject = (await countBySubject(db, userId, args.exam_id)).map((s) => ({ subject: s.subject, count: s.count }));
      return ok({
        count: questions.length,
        by_subject,
        questions: questions.map(questionView),
      });
    }),
  );

  // ---- stats & wrong answers ----

  server.registerTool(
    'get_stats',
    {
      title: '과목별 통계',
      description:
        '과목별 문제 수, 푼 문제 수, 정답률(0~1, 응시 기록이 없으면 null)을 반환합니다. Subject-level question counts and correct rates.',
      inputSchema: { exam_id: examId },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const subjects = (await getSubjectStats(db, userId, args.exam_id)).map((s) => ({
        subject: s.subject,
        question_count: s.questionCount,
        answered_count: s.answeredCount,
        correct_rate: s.correctRate,
      }));
      return ok({
        exam_id: args.exam_id,
        total_questions: subjects.reduce((sum, s) => sum + s.question_count, 0),
        subjects,
      });
    }),
  );

  server.registerTool(
    'get_wrong_answers',
    {
      title: '최근 오답 목록',
      description:
        '가장 최근 답이 오답인 문제 목록을 반환합니다 (문제, 보기, 정답, 사용자의 마지막 선택, 해설, 과목). 오답 분석이나 유사 문제 생성에 사용하세요. List recently missed questions with answers and explanations.',
      inputSchema: {
        exam_id: examId,
        limit: z.coerce.number().int().min(1).max(200).optional().describe('최대 개수, 기본 20'),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const items = (await getWrongAnswers(db, userId, args.exam_id, args.limit ?? 20)).map((w) => ({
        question_id: w.question.id,
        subject: w.question.subject,
        type: w.question.type,
        difficulty: w.question.difficulty,
        question: w.question.question,
        choices: w.question.choices,
        answer: w.question.answer,
        answer_text: choiceText(w.question, w.question.answer),
        last_selected: w.lastSelected,
        last_selected_text: choiceText(w.question, w.lastSelected),
        explanation: w.question.explanation,
        answered_at: w.answeredAt,
      }));
      return ok({
        count: items.length,
        message: items.length ? undefined : '오답이 없습니다.',
        wrong_answers: items,
      });
    }),
  );

  // ---- summaries ----

  server.registerTool(
    'save_summary',
    {
      title: '요약본 저장',
      description:
        '요약본(마크다운)을 시험에 저장합니다. 저장된 요약본은 웹의 요약본 페이지에서 보고 PDF로 내려받을 수 있습니다. Save a Markdown summary for an exam.',
      inputSchema: {
        exam_id: examId,
        title: z.string().min(1).max(200).describe('요약본 제목'),
        markdown: z
          .string()
          .min(1)
          .describe('요약본 본문 (마크다운: 제목, 목록, 표, 핵심 용어, 암기 포인트 등)'),
      },
    },
    safe(getUserId, async (args, userId) => {
      await requireExam(db, userId, args.exam_id);
      const s = await saveSummary(db, userId, args.exam_id, { title: args.title, markdown: args.markdown });
      return ok({
        message: '요약본을 저장했습니다.',
        summary: { id: s.id, exam_id: s.examId, title: s.title, created_at: s.createdAt },
      });
    }),
  );

  // ---- prompts ----

  server.registerPrompt(
    'generate_questions',
    {
      title: '문제 생성',
      description: '시험 자료를 검색해 근거 있는 문제를 만들고 save_questions로 저장하도록 안내합니다.',
      argsSchema: {
        exam_id: z.string().describe('시험 id'),
        subject: z.string().optional().describe('과목 이름 (선택, 없으면 전체 과목)'),
        count: z.string().optional().describe('생성할 문제 수 (기본 "10")'),
      },
    },
    ({ exam_id, subject, count }) => {
      const n = count?.trim() || '10';
      const scope = subject ? `과목 "${subject}"` : '전체 과목';
      const text = `시험 exam_id=${exam_id}의 ${scope} 문제 ${n}개를 만들어 저장해 주세요.

1. list_exams로 exam_id=${exam_id} 시험이 있는지 확인합니다. 없으면 사용자에게 알리고 중단합니다.
2. search_materials(exam_id=${exam_id}, query=...)를 여러 핵심 키워드로 호출해 근거 문단을 확보합니다.${subject ? ` 과목 "${subject}"과 관련된 키워드를 우선합니다.` : ''} list_exams나 list_questions로 기존 문제와 겹치지 않는지도 확인합니다.
3. 검색으로 확인된 내용만 근거로 문제 ${n}개를 작성합니다. 자료에 없는 사실을 만들지 않습니다.${subject ? ` 모든 문항의 subject는 "${subject}"로 합니다.` : ' 각 문항의 subject는 해당 과목 이름으로 씁니다.'} 객관식과 주관식을 섞고, 난이도(easy/medium/hard)를 고르게 분산합니다. 객관식 보기는 그럴듯한 오답을 포함하고 정답 위치를 한쪽에 몰리지 않게 합니다.
4. 각 문항은 다음 형식을 따릅니다:
${QUESTION_FORMAT_KO}
5. save_questions(exam_id=${exam_id}, questions=[...])를 한 번에 호출합니다.
6. 응답의 rejected 목록을 확인합니다. 사유를 보고 해당 문항만 고쳐서 다시 save_questions로 저장합니다. rejected가 비어 있을 때까지 반복합니다.
7. 마지막에 저장된 문제 수와 과목별 분포를 사용자에게 간단히 보고합니다.`;
      return { messages: [{ role: 'user', content: { type: 'text', text } }] };
    },
  );

  server.registerPrompt(
    'make_summary',
    {
      title: '요약본 생성',
      description: '시험 자료를 검색해 구조화된 마크다운 요약본을 만들고 save_summary로 저장하도록 안내합니다.',
      argsSchema: {
        exam_id: z.string().describe('시험 id'),
        subject: z.string().optional().describe('과목 이름 (선택, 없으면 전체 자료)'),
      },
    },
    ({ exam_id, subject }) => {
      const scope = subject ? `과목 "${subject}"` : '전체 자료';
      const text = `시험 exam_id=${exam_id}의 ${scope}을 요약본으로 정리해 저장해 주세요.

1. list_exams로 시험을 확인하고, list_questions 또는 get_wrong_answers로 학습자가 자주 틀리는 주제가 있는지 참고합니다.
2. search_materials(exam_id=${exam_id}, query=...)를 여러 주제 키워드로 호출해 자료 내용을 빠짐없이 확인합니다.${subject ? ` 과목 "${subject}"과 관련된 자료만 사용합니다.` : ''} 자료에 없는 내용은 쓰지 않습니다.
3. 마크다운 요약본을 작성합니다. 구성:
   - 최상위 제목(#)과 주제별 소제목(##, ###)
   - 핵심 개념은 글머리 기호 목록으로 정리
   - 비교가 필요한 내용은 표로 정리
   - "핵심 용어" 섹션: 용어와 짧은 정의
   - "암기 포인트" 섹션: 시험에 잘 나오는 항목을 짧게
4. save_summary(exam_id=${exam_id}, title=..., markdown=...)로 저장합니다. title에는 시험 이름과 범위(과목)를 포함합니다.
5. 저장 결과(요약본 id, 제목)를 사용자에게 알립니다.`;
      return { messages: [{ role: 'user', content: { type: 'text', text } }] };
    },
  );

}
