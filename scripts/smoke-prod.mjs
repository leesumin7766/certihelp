#!/usr/bin/env node
// End-to-end smoke test of CertiHelp's user-level flows against a deployed site (docs/DEPLOY.md, "배포 후 전체 점검").
//
// Usage:
//   BASE_URL=https://certihelp.vercel.app SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD=... node scripts/smoke-prod.mjs
//
// It signs up a throwaway account through the UI, signs in as the admin through the UI and runs the flows as that
// admin: exam, questions (4 valid + 1 invalid), practice, mock exam with known answers, results and wrong notes,
// dashboard, summary with a table and print PDF, the BYOK notice, the remote MCP connector (OAuth, 9 tools,
// save_questions). The throwaway account checks that it cannot see the admin's exam. Then the exam is deleted through
// the UI and the throwaway account through the admin API, and its old session is checked to be gone.
//
// Prints one PASS or FAIL line per step and exits 1 on the first failure (cleanup still runs). Exit 2 on bad input.
// Set HTTPS_PROXY (or https_proxy) to send the browser and API calls through a proxy; NO_PROXY hosts are not proxied. Sign-ins and sign-ups are paced
// at least 11 s apart (the server limits them to 3 per 10 s).
//
// Uses @playwright/test from the workspace (same version as the E2E suite). It never prints the admin password.

import { chromium, expect as baseExpect } from '@playwright/test';

// Production pages can take several seconds (cold starts, database round trips), so wait longer than the 5 s default.
const expect = baseExpect.configure({ timeout: 20_000 });
import { createHash, randomBytes } from 'node:crypto';

const BASE_URL = (process.env.BASE_URL ?? '').trim().replace(/\/+$/, '');
const ADMIN_EMAIL = (process.env.SMOKE_ADMIN_EMAIL ?? '').trim();
const ADMIN_PASSWORD = process.env.SMOKE_ADMIN_PASSWORD ?? '';
if (!/^https?:\/\/[^/]+$/.test(BASE_URL)) {
  console.error('BASE_URL 환경 변수에 배포 주소(예: https://certihelp.vercel.app)를 지정하세요.');
  process.exit(2);
}
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('SMOKE_ADMIN_EMAIL과 SMOKE_ADMIN_PASSWORD 환경 변수가 필요합니다.');
  process.exit(2);
}

const REDIRECT_URI = 'http://localhost:3299/callback'; // intercepted by the browser, nothing listens there
const MCP_URL = `${BASE_URL}/api/mcp`;
const AUTH_GAP_MS = 11_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

let lastAuthCallAt = 0;
/** Waits so that sign-ins and sign-ups are at least AUTH_GAP_MS apart. Call right before each one. */
async function paceAuth() {
  const wait = lastAuthCallAt + AUTH_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAuthCallAt = Date.now();
}

// ---- Fixtures -------------------------------------------------------------------------------------------------------

const throwaway = {
  name: `스모크 ${stamp}`,
  email: `smoke-${stamp}@certihelp.test`,
  password: `smoke-pass-${stamp}`,
};
const examName = `스모크 시험 ${stamp}`;
const summaryTitle = `스모크 요약 ${stamp}`;
const connectorName = `스모크 커넥터 ${stamp}`;

const q = (label) => `[${stamp}] ${label}`;
/** Four valid questions. `known` maps the question text to the correct choice index and its explanation. */
const VALID = [
  { subject: 'DB', question: q('3NF 조건은?'), choices: ['원자값', '부분 종속 없음', '이행 종속 없음', '후보키 없음'], answer: 2, explanation: 'EXPL-3NF' },
  { subject: 'OS', question: q('대기 상태의 설명은?'), choices: ['준비 상태', '실행 상태', '입출력 대기', '종료 상태'], answer: 0, explanation: 'EXPL-OS1' },
  { subject: 'OS', question: q('교착 상태 조건 개수는?'), choices: ['2', '3', '4', '5'], answer: 1, explanation: 'EXPL-OS2' },
  { subject: 'DB', question: q('정규화 목적은?'), choices: ['속도', '이상 현상 감소', '용량 증가', '보안'], answer: 1, explanation: 'EXPL-DB2' },
];
const INVALID = { subject: 'DB', type: 'multiple_choice', question: q('잘못된 문제'), choices: ['a', 'b', 'c', 'd'], answer: 9, explanation: '' };
const toImport = (item) => ({ subject: item.subject, type: 'multiple_choice', question: item.question, choices: item.choices, answer: item.answer, explanation: item.explanation, difficulty: 'medium' });
const KNOWN = new Map(VALID.map((item) => [item.question, item]));

// ---- Helpers --------------------------------------------------------------------------------------------------------

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Parses a JSON-RPC reply from the MCP endpoint (plain JSON or a single SSE event stream). */
async function readRpc(res, id) {
  const text = await res.text();
  if ((res.headers()['content-type'] ?? '').includes('text/event-stream')) {
    for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const msg = JSON.parse(line.slice(5).trim());
      if (msg.id === id) return msg;
    }
    throw new Error(`MCP 응답에 요청 ${id}의 결과가 없습니다.`);
  }
  return JSON.parse(text);
}

const results = [];
let stepNo = 0;
/** Runs one named step: prints PASS, or FAIL with the reason and rethrows so the run stops. */
async function step(name, fn) {
  stepNo += 1;
  const label = `${String(stepNo).padStart(2, '0')}. ${name}`;
  try {
    const value = await fn();
    results.push({ label, ok: true });
    console.log(`PASS  ${label}`);
    return value;
  } catch (err) {
    const reason = (err instanceof Error ? err.message : String(err)).split('\n').slice(0, 4).join(' | ');
    results.push({ label, ok: false });
    console.log(`FAIL  ${label}: ${reason}`);
    throw err;
  }
}

// ---- Run ------------------------------------------------------------------------------------------------------------

/**
 * Browser proxy from HTTPS_PROXY. NO_PROXY entries (plain host names only: CIDRs and wildcards are not valid for the
 * browser) and the loopback hosts bypass it, so a local server is reached directly.
 */
function browserProxy() {
  const server = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!server) return undefined;
  const noProxy = (process.env.NO_PROXY || process.env.no_proxy || '')
    .split(',')
    .map((h) => h.trim())
    .filter((h) => h && !/[/:*]/.test(h));
  return { server, bypass: ['localhost', '127.0.0.1', ...noProxy].join(',') };
}
const browser = await chromium.launch({ proxy: browserProxy() });
const contexts = [];
/** A browser context with the site as base URL. Its cookies are the account's session. */
async function newContext() {
  const ctx = await browser.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { origin: BASE_URL } });
  ctx.setDefaultTimeout(20_000);
  contexts.push(ctx);
  return ctx;
}

const state = { examId: null, examDeleted: false, throwawayId: null, throwawayDeleted: false, adminCtx: null, throwawayCtx: null };

async function signUpThroughUi(page, user) {
  await page.goto('/sign-up');
  await page.getByLabel('이름', { exact: true }).fill(user.name);
  await page.getByLabel('이메일', { exact: true }).fill(user.email);
  await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(user.password);
  await paceAuth();
  await page.getByRole('button', { name: '가입하기' }).click();
  await expect(page).toHaveURL(`${BASE_URL}/`);
}

async function signInThroughUi(page, email, password) {
  await page.goto('/sign-in');
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(password);
  await paceAuth();
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page).toHaveURL(`${BASE_URL}/`);
}

async function examIdFromHome(page, name) {
  const card = page.getByTestId('exam-card').filter({ hasText: name });
  await expect(card).toHaveCount(1);
  const href = await card.getByTestId('exam-card-link').getAttribute('href');
  return Number(href.split('/').pop());
}

async function cleanupAfterFailure() {
  if (state.examId && !state.examDeleted && state.adminCtx) {
    await step('정리: 시험 삭제 (API)', async () => {
      const res = await state.adminCtx.request.delete(`/api/exams/${state.examId}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`HTTP ${res.status()}`);
      state.examDeleted = true;
    }).catch(() => undefined);
  }
  if (state.throwawayId && !state.throwawayDeleted && state.adminCtx) {
    await step('정리: 임시 사용자 삭제 (관리자 API)', async () => {
      const res = await state.adminCtx.request.delete(`/api/admin/users/${state.throwawayId}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`HTTP ${res.status()}`);
      state.throwawayDeleted = true;
    }).catch(() => undefined);
  }
}

let exitCode = 0;
try {
  // 1. Throwaway sign-up through the UI.
  state.throwawayCtx = await newContext();
  const tPage = await state.throwawayCtx.newPage();
  await step('임시 사용자 가입 (UI)', () => signUpThroughUi(tPage, throwaway));

  // 2. A normal user does not see the admin area.
  await step('일반 사용자에게 /admin은 404', async () => {
    const res = await tPage.goto('/admin');
    expect(res?.status()).toBe(404);
  });

  // 3. Admin sign-in through the UI.
  state.adminCtx = await newContext();
  const aPage = await state.adminCtx.newPage();
  await step('관리자 로그인 (UI)', async () => {
    await signInThroughUi(aPage, ADMIN_EMAIL, ADMIN_PASSWORD);
    await expect(aPage.getByRole('link', { name: '관리', exact: true })).toHaveCount(1);
  });

  // 4. Exam created through the home form.
  await step('학습 공간 만들기 (UI)', async () => {
    await aPage.goto('/study');
    await aPage.getByLabel('학습 공간 이름').fill(examName);
    await aPage.getByLabel('과목 (쉼표로 구분)').fill('DB, OS');
    await aPage.getByLabel('제한시간(분)').fill('60');
    await aPage.getByLabel('합격 점수').fill('60');
    await aPage.getByRole('button', { name: '학습 공간 만들기' }).click();
    state.examId = await examIdFromHome(aPage, examName);
    expect(state.examId).toBeGreaterThan(0);
  });
  const examUrl = `/exams/${state.examId}`;

  // 5. Import 4 valid and 1 invalid question through the JSON form.
  await step('문제 가져오기: 유효 4개 + 잘못된 1개 (UI)', async () => {
    await aPage.goto(examUrl);
    await aPage.getByTestId('import-textarea').fill(JSON.stringify([...VALID.map(toImport), INVALID]));
    await aPage.getByTestId('import-submit').click();
    await expect(aPage.getByTestId('import-rejected')).toHaveCount(1);
    await expect(aPage.getByTestId('import-rejected')).toContainText('answer');
    await aPage.goto(examUrl);
    await expect(aPage.getByTestId('question-count')).toHaveText('4');
  });

  // 6. Practice: a wrong answer shows the explanation.
  let practiceWrongText = '';
  await step('연습 모드: 오답 선택 시 해설 표시', async () => {
    await aPage.goto(`${examUrl}/solve?mode=practice&subject=DB`);
    const questionText = (await aPage.getByTestId('question-text').textContent())?.trim() ?? '';
    const item = KNOWN.get(questionText);
    expect(item, `알 수 없는 문제: ${questionText}`).toBeTruthy();
    practiceWrongText = questionText;
    const wrong = (item.answer + 1) % item.choices.length;
    await aPage.getByTestId(`choice-${wrong}`).click();
    await aPage.getByTestId('check-answer').click();
    await expect(aPage.getByTestId('explanation')).toContainText(item.explanation);
    await expect(aPage.getByTestId('my-answer')).toContainText(item.choices[wrong]);
  });

  // 7. Mock exam with known answers: 3 of 4 correct (the wrong one is the practice question), so 75 points, passed.
  let mockId = 0;
  await step('모의고사: 알려진 답안으로 채점 → 75점 합격', async () => {
    const start = await aPage.request.post('/api/attempts', { data: { examId: state.examId, mode: 'mock' } });
    expect(start.status(), await start.text()).toBe(201);
    const started = await start.json();
    mockId = started.attemptId;
    expect(started.questions).toHaveLength(VALID.length);
    for (const question of started.questions) {
      const item = KNOWN.get(question.question);
      expect(item, `알 수 없는 문제: ${question.question}`).toBeTruthy();
      const selected = question.question === practiceWrongText ? (item.answer + 1) % item.choices.length : item.answer;
      const saved = await aPage.request.post(`/api/attempts/${mockId}/answers`, { data: { questionId: question.id, selected } });
      expect(saved.ok(), await saved.text()).toBeTruthy();
    }
    const done = await aPage.request.post(`/api/attempts/${mockId}/finish`);
    expect(done.ok(), await done.text()).toBeTruthy();
    const body = await done.json();
    expect(body).toMatchObject({ score: 75, correct: 3, total: 4 });

    await aPage.goto(`/attempts/${mockId}`);
    await expect(aPage.getByTestId('score')).toHaveText('75');
    await expect(aPage.getByTestId('pass-badge')).toBeVisible();
  });

  // 8. Result explanations and the wrong note.
  await step('결과 해설과 오답노트', async () => {
    await aPage.goto(`/attempts/${mockId}`);
    await expect(aPage.getByTestId('result-item')).toHaveCount(VALID.length);
    await expect(aPage.getByTestId('explanation').filter({ hasText: KNOWN.get(practiceWrongText).explanation })).toHaveCount(1);
    await aPage.goto(`${examUrl}/wrong`);
    await expect(aPage.getByTestId('wrong-item').filter({ hasText: practiceWrongText })).toHaveCount(1);
  });

  // 9. Dashboard rows for subjects and attempts.
  await step('대시보드: 과목별 현황과 응시 기록', async () => {
    await aPage.goto(examUrl);
    await expect(aPage.getByTestId('subject-row')).toHaveCount(2);
    await expect(aPage.getByTestId('subject-question-count').first()).toBeVisible();
    await expect(aPage.locator('a[href^="/attempts/"]')).not.toHaveCount(0);
  });

  // 10. No API key: the BYOK notice is shown instead of the generator.
  await step('BYOK: 키가 없으면 설정 안내 표시', async () => {
    await aPage.goto(examUrl);
    // The advanced section (JSON, MCP, BYOK) is collapsed once the study space has questions.
    await aPage.getByText('문제 직접 추가 (고급)').click();
    await expect(aPage.getByTestId('byok-no-key')).toBeVisible();
    await expect(aPage.getByTestId('byok-panel')).toHaveCount(0);
  });

  // 11. Summary with a table; print PDF.
  await step('요약본: 표 렌더링과 인쇄용 PDF', async () => {
    await aPage.goto(`${examUrl}/summaries`);
    await aPage.getByTestId('summary-title-input').fill(summaryTitle);
    await aPage.getByTestId('summary-markdown-input').fill(`# 스모크 요약\n\n- 정규화 목적\n\n| 단계 | 조건 |\n|---|---|\n| 3NF | 이행 종속 없음 |`);
    await aPage.getByTestId('summary-submit').click();
    await aPage.getByTestId('summary-item').filter({ hasText: summaryTitle }).getByRole('link').click();
    await expect(aPage.getByTestId('summary-article').locator('table')).toBeVisible();
    await aPage.emulateMedia({ media: 'print' });
    const pdf = await aPage.pdf({ format: 'A4', printBackground: true });
    expect(pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
    await aPage.emulateMedia({ media: 'screen' });
  });

  // 12. Remote MCP connector: register, consent, token, tools, save_questions visible on the web.
  await step('원격 MCP: 등록·연결 허용·토큰·도구 9개·문제 저장', async () => {
    const reg = await state.adminCtx.request.post('/api/auth/oauth2/register', {
      data: {
        client_name: connectorName,
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope: 'openid profile email offline_access',
      },
    });
    expect(reg.status(), await reg.text()).toBe(201);
    const clientId = (await reg.json()).client_id;

    const verifier = base64url(randomBytes(48));
    const challenge = base64url(createHash('sha256').update(verifier).digest());
    const state0 = base64url(randomBytes(16));
    const authorize = new URL('/api/auth/oauth2/authorize', BASE_URL);
    authorize.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid profile email offline_access',
      state: state0,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource: MCP_URL,
    }).toString();

    const page = await state.adminCtx.newPage();
    let captured;
    await page.route(
      (url) => url.toString().startsWith(REDIRECT_URI),
      async (route) => {
        captured ??= new URL(route.request().url());
        await route.fulfill({ status: 200, contentType: 'text/plain', body: 'callback captured' });
      },
    );
    await page.goto(authorize.toString());
    await expect(page).toHaveURL(/\/consent\?/);
    await expect(page.getByText(connectorName, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '허용' }).click();
    await expect.poll(() => captured, { timeout: 20_000 }).toBeDefined();
    await page.close();
    expect(captured.searchParams.get('state')).toBe(state0);
    const code = captured.searchParams.get('code');
    expect(code, 'authorization code').toBeTruthy();

    const tokenRes = await state.adminCtx.request.post('/api/auth/oauth2/token', {
      form: {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: verifier,
        resource: MCP_URL,
      },
    });
    expect(tokenRes.status(), await tokenRes.text()).toBe(200);
    const accessToken = (await tokenRes.json()).access_token;

    const call = async (id, method, params, sessionId) => {
      const headers = { authorization: `Bearer ${accessToken}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' };
      if (sessionId) headers['mcp-session-id'] = sessionId;
      const body = { jsonrpc: '2.0', method, ...(id === undefined ? {} : { id }), ...(params === undefined ? {} : { params }) };
      return state.adminCtx.request.post(MCP_URL, { headers, data: body });
    };

    const init = await call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'certihelp-smoke', version: '1.0.0' } });
    expect(init.status(), await init.text()).toBe(200);
    const sessionId = init.headers()['mcp-session-id'];
    expect((await readRpc(init, 1)).result?.serverInfo, 'initialize result').toBeTruthy();
    const initialized = await call(undefined, 'notifications/initialized', undefined, sessionId);
    expect(initialized.status()).toBeLessThan(300);

    const listed = await readRpc(await call(2, 'tools/list', {}, sessionId), 2);
    expect(listed.result.tools).toHaveLength(9);

    const saveRes = await call(3, 'tools/call', {
      name: 'save_questions',
      arguments: { exam_id: state.examId, questions: [toImport({ ...VALID[0], question: q('MCP 문제') }), INVALID] },
    }, sessionId);
    const saved = JSON.parse((await readRpc(saveRes, 3)).result.content[0].text);
    expect(saved.saved).toBe(1);
    expect(saved.rejected).toHaveLength(1);

    await aPage.goto(examUrl);
    await expect(aPage.getByTestId('question-count')).toHaveText('5');
  });

  // 13. Isolation: the throwaway account cannot read or write the admin's exam.
  await step('다른 사용자는 관리자의 시험에 접근할 수 없음 (404)', async () => {
    const page = await state.throwawayCtx.newPage();
    const res = await page.goto(examUrl);
    expect(res?.status()).toBe(404);
    const api = await state.throwawayCtx.request.post(`/api/exams/${state.examId}/summaries`, { data: { title: 'x', markdown: 'x' } });
    expect(api.status()).toBe(404);
    await page.close();
  });

  // 14. Delete the exam through the dashboard (owner-only, name typed in).
  await step('시험 삭제 (UI, 이름 입력 확인)', async () => {
    await aPage.goto(examUrl);
    await aPage.getByTestId('exam-delete-toggle').click();
    await aPage.getByTestId('exam-delete-confirm-input').fill(examName);
    await aPage.getByTestId('exam-delete-confirm').click();
    await expect(aPage).toHaveURL(`${BASE_URL}/study`);
    state.examDeleted = true;
    const gone = await aPage.goto(examUrl);
    expect(gone?.status()).toBe(404);
  });

  // 15. Delete the throwaway account through the admin API.
  await step('임시 사용자 삭제 (관리자 API)', async () => {
    const list = await state.adminCtx.request.get('/api/admin/users');
    expect(list.status()).toBe(200);
    const row = (await list.json()).users.find((u) => u.email === throwaway.email);
    expect(row, '임시 사용자 행').toBeTruthy();
    state.throwawayId = row.id;
    const res = await state.adminCtx.request.delete(`/api/admin/users/${row.id}`);
    expect(res.status(), await res.text()).toBe(200);
    state.throwawayDeleted = true;
  });

  // 16. The deleted account's session no longer works.
  await step('삭제된 사용자의 세션은 더 이상 동작하지 않음', async () => {
    const session = await state.throwawayCtx.request.get('/api/auth/get-session');
    expect(session.status()).toBe(200);
    expect(await session.json(), 'session after account deletion').toBeNull();
    const api = await state.throwawayCtx.request.get(`/api/attempts/1`);
    expect(api.status()).toBe(401);
    const page = await state.throwawayCtx.newPage();
    await page.goto('/study');
    await expect(page).toHaveURL(/\/sign-in/);
    await page.close();
  });
} catch {
  exitCode = 1;
} finally {
  if (exitCode !== 0) await cleanupAfterFailure();
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} 단계 통과${failed ? `, ${failed}개 실패` : ''}.`);
process.exit(exitCode || (failed ? 1 : 0));
