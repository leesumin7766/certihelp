import 'server-only';
import { type ModelId } from './byok';

export const GENERATE_TIMEOUT_MS = 120_000;
export const MAX_CONTEXT_CHARS = 6000;

/** Korean system prompt: the question JSON contract (same fields as the MCP server's save_questions). */
export function buildSystemPrompt(): string {
  return `당신은 자격증 시험 문제를 만드는 출제자입니다. 사용자가 준 자료(있을 때)에 근거해서만 문제를 만드세요.

출력은 JSON 배열 하나만 작성하세요. 설명, 머리말, 마크다운 설명문을 붙이지 마세요.

각 문항은 다음 형식을 따릅니다:
{
  "subject": "과목명 (필수)",
  "type": "multiple_choice" 또는 "short_answer" (필수),
  "question": "문제 본문 (필수, 비어 있으면 안 됨)",
  "choices": ["보기1", "보기2", ...] (객관식은 2~6개 필수, 주관식은 [] 또는 생략),
  "answer": 객관식이면 정답 보기의 0부터 시작하는 index 정수 (예: 두 번째 보기가 정답이면 1), 주관식이면 정답 문자열 (비어 있으면 안 됨),
  "explanation": "해설 (권장)",
  "difficulty": "easy" | "medium" | "hard",
  "source_ref": "근거 자료 제목 등 (선택)"
}

규칙:
- 객관식의 answer는 choices 범위 안의 정수 index여야 합니다.
- 보기끼리 중복되지 않게 만드세요.
- 요청한 과목과 개수, 난이도를 지키세요.`;
}

export function buildUserPrompt(input: {
  subject?: string;
  count: number;
  difficulty?: string;
  context?: string;
}): string {
  const lines = [
    `과목: ${input.subject ?? '시험 전체 과목에서 고르게'}`,
    `개수: ${input.count}개`,
    `난이도: ${input.difficulty ?? '여러 난이도를 섞어서'}`,
  ];
  if (input.context) {
    lines.push('', '아래 시험 자료에 근거해 문제를 만드세요. 자료에 없는 내용은 출제하지 마세요.', '<자료>', input.context, '</자료>');
  }
  lines.push('', `JSON 배열만 출력하세요. 배열 길이는 ${input.count}입니다.`);
  return lines.join('\n');
}

export interface ContextChunk {
  materialId: number;
  title: string;
  content: string;
}

/**
 * Builds the grounding context from full chunks, capped at MAX_CONTEXT_CHARS. Chunks are taken
 * round-robin across materials so one long material does not crowd out the others.
 */
export function buildContext(chunks: ContextChunk[]): string {
  const groups = new Map<number, ContextChunk[]>();
  for (const c of chunks) {
    const list = groups.get(c.materialId) ?? [];
    list.push(c);
    groups.set(c.materialId, list);
  }
  const queues = [...groups.values()];
  let out = '';
  for (let round = 0; out.length < MAX_CONTEXT_CHARS && queues.some((q) => q.length > 0); round++) {
    for (const queue of queues) {
      const chunk = queue.shift();
      if (!chunk) continue;
      const block = `[${chunk.title}]\n${chunk.content.trim()}\n\n`;
      const room = MAX_CONTEXT_CHARS - out.length;
      if (room <= 0) break;
      out += Array.from(block).slice(0, room).join('');
    }
  }
  return out.trim();
}

/**
 * Pulls the JSON array out of a model reply. Handles ```json fences and surrounding prose by
 * taking the outermost [ ... ] span. Returns null when no valid JSON array is found.
 */
export function extractJsonArray(text: string): unknown[] | null {
  let body = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(body);
  if (fence) body = fence[1].trim();
  const start = body.indexOf('[');
  const end = body.lastIndexOf(']');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(body.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export type UpstreamResult =
  | { ok: true; text: string }
  | { ok: false; status: 401 | 429 | 502 | 504; message: string };

/**
 * Calls the Anthropic Messages API with plain fetch. The key is sent only in the x-api-key header
 * and is never included in any returned message or log line.
 */
export async function callAnthropic(args: {
  apiKey: string;
  model: ModelId;
  system: string;
  user: string;
}): Promise<UpstreamResult> {
  const base = (process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/v1/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': args.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: args.model,
        max_tokens: 8000,
        system: args.system,
        messages: [{ role: 'user', content: args.user }],
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (res.status === 401) return { ok: false, status: 401, message: 'API 키가 올바르지 않습니다.' };
    if (res.status === 429) return { ok: false, status: 429, message: '요청 한도 초과입니다. 잠시 후 다시 시도하세요.' };
    if (!res.ok) {
      return { ok: false, status: 502, message: `AI 제공자 오류가 발생했습니다 (HTTP ${res.status}).` };
    }

    const json = (await res.json()) as { content?: { type?: string; text?: string }[] };
    const text = (json.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('');
    return { ok: true, text };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, status: 504, message: 'AI 응답 시간이 120초를 넘어 중단했습니다. 개수를 줄여 다시 시도하세요.' };
    }
    return { ok: false, status: 502, message: 'AI 제공자에 연결하지 못했습니다.' };
  } finally {
    clearTimeout(timer);
  }
}
