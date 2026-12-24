# CertiHelp — AI 자격증 시험 준비 도우미

[![CI](https://github.com/leesumin7766/certihelp/actions/workflows/ci.yml/badge.svg)](https://github.com/leesumin7766/certihelp/actions/workflows/ci.yml)

시험 자료를 넣으면 AI가 **문제은행**을 만들고, 사용자는 **실제 CBT 시험과 같은 화면**에서 문제를 풀고,
오답노트·통계·요약본 PDF로 복습하는 웹 서비스입니다.

## 핵심 설계 원칙

| 원칙 | 설명 |
|---|---|
| **AI 비용 0원 (기본)** | AI는 사용자가 이미 쓰는 Claude / ChatGPT 등의 앱에서 돌아갑니다. CertiHelp는 **MCP 서버**로 그 AI에 "도구"를 제공합니다. |
| **API 방식은 선택 (BYOK)** | 웹 안에서 바로 AI를 쓰고 싶은 사용자만 **본인 API 키**를 넣어 사용합니다. 운영자가 사용료를 내지 않습니다. |
| **AI 무관한 문제 형식** | 문제는 고정된 JSON 스키마로 저장되므로 Claude, ChatGPT, Gemini 중 무엇이 만들어도 같은 UI에서 풀 수 있습니다. |
| **로컬 우선** | DB는 libSQL(`@libsql/client`)을 씁니다. 기본은 로컬 SQLite 파일이라 별도 DB 설치 없이 Windows/macOS/Linux에서 바로 동작하고, 배포할 때는 같은 코드로 Turso(호스팅 libSQL)를 가리키면 됩니다. |

## 전체 구조

```
[사용자의 Claude Desktop / Claude Code / ChatGPT ...]
        │  MCP (stdio, 또는 원격 Streamable HTTP + OAuth)
        ▼
 apps/mcp  ── MCP 서버: 자료 저장·검색, 문제 저장, 오답 조회, 요약본 저장
        │
        ▼
 packages/core ── DB 스키마, 저장소(Repository), 문제 검증(zod)   ◀── 공용
        ▲
        │
 apps/web  ── Next.js 웹: 문제은행, CBT 풀이, 채점, 오답노트, 통계, 요약본 PDF
              (선택) BYOK: 사용자 API 키로 웹에서 바로 문제 생성
```

웹과 MCP 서버는 **같은 DB**를 공유합니다. 로컬에서는 `data/certihelp.db` 파일이고, 환경변수 `CERTIHELP_DB_URL`로 바꿀 수 있습니다. 배포 환경에서는 `TURSO_DATABASE_URL`과 `TURSO_AUTH_TOKEN`을 씁니다.
그래서 Claude 대화창에서 만든 문제가 웹에 바로 나타납니다.

### 디렉터리

```
certihelp/
├── README.md
├── package.json              # npm workspaces 루트
├── data/                     # SQLite DB (git 제외)
├── packages/
│   └── core/                 # @certihelp/core
│       ├── src/db.ts         # 연결, 마이그레이션
│       ├── src/schema.ts     # zod 스키마 (문제, 시험, 자료, 요약본)
│       ├── src/repo/*.ts     # exams, materials, questions, attempts, summaries
│       └── test/*.test.ts
├── apps/
│   ├── mcp/                  # @certihelp/mcp  (MCP 서버, stdio)
│   │   ├── src/register.ts   # 도구·프롬프트 등록 (registerCertihelp, 웹 /api/mcp와 공용)
│   │   ├── src/server.ts     # stdio·테스트용 서버 (고정 계정)
│   │   ├── src/index.ts      # stdio 진입점
│   │   └── test/*.test.ts
│   └── web/                  # @certihelp/web  (Next.js App Router)
│       ├── app/              # 페이지, API 라우트
│       └── e2e/              # Playwright E2E
```

## 데이터 모델

| 테이블 | 주요 컬럼 |
|---|---|
| `exams` | id, user_id(소유자), name(예: 정보처리기사 필기), description, subjects(JSON 배열), time_limit_min, pass_score |
| `user`, `session`, `account`, `verification` | Better Auth 계정·세션 테이블 (마이그레이션 v3). 다른 테이블은 exam_id를 통해 소유자가 정해짐 |
| `materials` | id, exam_id, title, content(텍스트), created_at — 검색용 FTS5 테이블 `materials_fts`(청크 단위) |
| `questions` | id, exam_id(개인 문제: 학습 공간 id, 공용 문제: NULL), subject, type, question, choices(JSON), answer, explanation, difficulty, source_ref, created_by(mcp/api/import), created_at, **scope**(personal/shared), **cert_id**(공용 문제의 자격증), **status**(draft/published/hidden, 공용 문제), reviewed_by, reviewed_at, seed_key(기본 세트 가져오기 중복 방지) |
| `question_reports` | id, question_id, user_id, reason(wrong_answer/typo/unclear/other), comment, created_at, resolved_at, resolved_by. 열린 신고는 사용자당 문제 하나 |
| `attempts` | id, exam_id, mode(practice/mock), started_at, finished_at, score, total, kind(daily/full/quick, NULL), time_limit_min(NULL) |
| `attempt_answers` | attempt_id, question_id, selected, is_correct |
| `summaries` | id, exam_id, title, markdown, created_at |

### 문제 JSON 형식 (모든 AI 공통)

```json
{
  "subject": "데이터베이스 구축",
  "type": "multiple_choice",
  "question": "다음 중 제3정규형(3NF)의 조건으로 옳은 것은?",
  "choices": ["...", "...", "...", "..."],
  "answer": 2,
  "explanation": "이행적 함수 종속을 제거한 상태가 3NF이다.",
  "difficulty": "medium",
  "source_ref": "자료 p.42"
}
```

- `type`: `multiple_choice`(객관식, `answer`는 0부터 시작하는 보기 번호) 또는 `short_answer`(주관식, `answer`는 문자열)
- `difficulty`: `easy` | `medium` | `hard`
- 객관식은 보기 2~6개. `answer`는 보기 범위 안이어야 합니다.

## MCP 서버 도구

| 도구 | 설명 |
|---|---|
| `list_exams` | 등록된 시험 목록 |
| `create_exam` | 시험 등록 (이름, 과목, 제한시간, 합격점수) |
| `add_material` | 시험 자료(텍스트)를 저장하고 검색용으로 청크 분할 |
| `search_materials` | 자료 키워드 검색 (FTS5). AI가 근거를 찾을 때 사용 |
| `save_questions` | 생성한 문제를 일괄 저장. 스키마 검증 후 잘못된 문항은 사유와 함께 거절 |
| `list_questions` | 시험/과목별 문제 조회 |
| `get_stats` | 과목별 정답률, 풀이 횟수 |
| `get_wrong_answers` | 최근 오답 목록 (오답 분석·유사 문제 생성용) |
| `save_summary` | 요약본(마크다운) 저장 → 웹에서 PDF로 다운로드 |

**프롬프트**: `generate_questions`(시험·과목·개수를 받아 자료 검색 → 문제 생성 → `save_questions` 호출까지 안내),
`make_summary`(자료를 요약해 `save_summary`로 저장).

### 원격 MCP 연결 (claude.ai / ChatGPT)

웹 앱이 `/api/mcp`에서 Streamable HTTP MCP 서버를 열고, 같은 앱이 OAuth 2.1 인증 서버(`@better-auth/oauth-provider`)입니다.
연결한 AI는 로그인한 계정의 데이터만 읽고 쓸 수 있습니다. 같은 도구 9개와 프롬프트 2개를 씁니다.

| 항목 | 값 |
|---|---|
| MCP 주소 | `https://<배포주소>/api/mcp` |
| 발급자 (issuer) | `https://<배포주소>/api/auth` |
| 메타데이터 | `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration` |
| 인증 | OAuth 2.1 (PKCE 필수, 동적 클라이언트 등록). 로그인 후 "허용" 화면에서 승인 |

- **claude.ai**: 설정 → 커넥터 → 커스텀 커넥터 추가 → MCP 주소 입력 → 로그인 → 연결 허용
- **ChatGPT**: 설정 → 앱/커넥터 → 개발자 모드 → 같은 MCP 주소로 커넥터 추가 → 로그인 → 허용
- **로컬 점검**: `npx @modelcontextprotocol/inspector`를 실행하고 전송 방식 `Streamable HTTP`, 주소 `http://localhost:3000/api/mcp`를 입력한 뒤 인증 흐름을 따릅니다.
- **배포(Vercel) 환경 변수**: `BETTER_AUTH_URL`(선택. 배포 주소, 발급자와 토큰 대상 주소의 기준. 비우면 Vercel 운영 도메인), `BETTER_AUTH_SECRET`(필수), `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`.
- **배포 절차**: Vercel과 Turso 설정, 첫 실행, 커넥터 연결, 문제 해결은 [`docs/DEPLOY.md`](docs/DEPLOY.md)를 참고하세요. 배포 후 `node scripts/check-deploy.mjs https://<배포 도메인>`으로 엔드포인트를 점검합니다.

### Claude Desktop / Claude Code 연결 (로컬)

```bash
npm run build -w @certihelp/mcp
```

Claude Desktop `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "certihelp": {
      "command": "node",
      "args": ["C:\\Users\\admin\\certihelp\\apps\\mcp\\dist\\index.js"],
      "env": { "CERTIHELP_DB_URL": "file:C:/Users/admin/certihelp/data/certihelp.db" }
    }
  }
}
```

Claude Code:

```bash
claude mcp add certihelp -- node apps/mcp/dist/index.js
```

## 웹 화면

| 경로 | 기능 |
|---|---|
| `/` | **대시보드** (로그인 불필요): 지금 접수 중인 시험, 곧 접수 시작하는 시험, 내 시험 D-day, 내 학습 통계, 이용 3단계, 기능 바로가기. 로그인하면 개인 섹션이 채워짐 |
| `/schedules` | 시험 일정 (로그인 불필요): 접수 상태·자격증 필터, 표(PC) / 카드(모바일), 출처 링크와 최종 확인일 |
| `/certs/[slug]` | 자격증 상세 (로그인 불필요): 시험 정보, 과목 구성, 합격 기준, 다가오는 회차, **이 시험 준비하기** (목표 시험 + 학습 공간 생성) |
| `/guide` | 사용 안내 (로그인 불필요): 기능별 사용법, claude.ai·Claude Desktop 연결(MCP 주소 `/api/mcp`), BYOK |
| `/study` | 내 학습 공간 (로그인 필요): 문제은행 목록과 학습 공간 만들기. 예전 `/exams`는 여기로 이동 |
| `/exams/[id]` | 학습 공간 대시보드: 문제 수(공용·내 문제), 연습(과목 선택·취약 과목), 모의고사, 오답노트, 과목별 정답률, 최근 응시 기록. 문제가 없으면 "공용 문제를 준비 중" 안내. 맨 아래 **문제 직접 추가 (고급)**(JSON 가져오기, MCP, BYOK). 이전 문구: 시험 대시보드, 문제 JSON 가져오기. 소유자는 시험 정보를 수정하거나 시험을 삭제(이름 입력 확인)하고, 문제 목록에서 문제를 수정·삭제 |
| `/exams/[id]/solve?mode=practice` | 연습 모드: 한 문제씩 풀고 즉시 정답·해설 확인 |
| `/exams/[id]/solve?mode=mock` | 모의고사 모드: CBT 형식(타이머, 문항 번호판, 답안 표시, 제출 후 일괄 채점) |
| `/attempts/[id]` | 채점 결과: 점수, 합격 여부, 문항별 정오와 해설 |
| `/exams/[id]/wrong` | 오답노트: 틀린 문제만 다시 풀기 |
| `/exams/[id]/summaries` | 요약본 목록·보기, PDF 다운로드 (브라우저 인쇄 기반). 요약본 화면에서 삭제 가능 |
| `/sign-in`, `/sign-up` | 이메일·비밀번호 로그인과 회원가입. Google 설정이 있으면 "Google로 계속하기"가 위에 나옴. 모든 화면과 API는 로그인이 필요하며, 시험·응시·문제·요약본은 소유자만 볼 수 있음 |
| `/consent` | 원격 MCP 연결 허용 화면 (OAuth 동의). 로그인된 사용자만 열림 |
| `/settings` | 계정: Google 계정 연결(Google 설정이 있을 때), 비밀번호 변경(다른 기기 로그인 해제. Google로만 가입한 계정은 비밀번호가 없어 이 항목 대신 안내), 계정 삭제(비밀번호 확인, Google로만 가입한 계정은 이메일 입력과 최근 로그인으로 확인, 시험·문제·응시 기록 등 모든 데이터 함께 삭제). (선택) BYOK API 키 설정 — 키는 브라우저 localStorage에만 저장, 서버 DB에는 저장하지 않음 |
| `/admin` | 관리자 전용 (그 외 사용자는 404). **문제은행** 탭: 자격증별 공용 문제 상태별 수, 기본 문제 세트 가져오기(초안), 필터·다중 선택 공개·숨기기, 문제 수정, 열린 신고 처리. **사용자** 탭: 수·로그인 방식(Google·이메일)·역할 변경(user↔admin)·삭제(시험 내용은 보이지 않고 개수만). **자격증·일정** 탭: 자격증 정보 수정·추가, 회차 일정 추가·수정·삭제 (출처 URL 필수, 저장 시 최종 확인일 기록). 상단 메뉴 이름은 "관리 페이지" |

## 성능 메모

운영 DB(Turso)는 요청마다 네트워크 왕복이 한 번씩 일어나므로, 페이지 속도는 **순차로 실행되는 쿼리 수**가 좌우합니다. 측정 도구는 기본적으로 꺼져 있고, 환경변수로만 켭니다.

| 환경변수 | 효과 |
|---|---|
| `CERTIHELP_DB_DEBUG=1` | DB 왕복을 세어 서버 콘솔에 요청마다 한 줄씩 남깁니다. 예: `[db] /exams/1 round-trips=24 waves=6 db=2430ms total=761ms` |
| `CERTIHELP_DB_LATENCY_MS=100` | (로컬 측정 전용, `CERTIHELP_DB_DEBUG=1`과 함께) 왕복마다 지정한 ms만큼 기다립니다. 원격 DB 거리 흉내 |

- `round-trips`는 DB 호출 횟수(트랜잭션의 BEGIN·COMMIT 포함)입니다. `waves`는 동시에 나간 호출을 한 묶음으로 본 **임계 경로**의 왕복 수입니다. 페이지 목표는 `waves` 6 이하입니다.
- 두 값 모두 환경변수를 끄면 코드 경로에 아무것도 남지 않습니다(`traceClient`가 원래 클라이언트를 그대로 돌려줍니다).
- 측정은 요청을 한 번에 하나씩 보내야 정확합니다(요청 추적이 "현재 요청" 하나를 기준으로 셉니다).

```bash
# 시드 데이터가 있는 로컬 DB에서 왕복 수 보기
CERTIHELP_DB_DEBUG=1 CERTIHELP_DB_LATENCY_MS=100 npm run dev
```

구현 원칙:

- 서로 의존하지 않는 읽기는 `Promise.all`로 한 번에 보냅니다. 접근 권한 확인(`assertExam` 등)도 같은 묶음에 넣으며, 확인이 실패하면 읽은 결과는 버리고 같은 오류를 던집니다.
- 학습 공간·목표·오답·모의고사·학습 계획처럼 항목마다 쿼리를 던지던 반복은 `IN (...)`, `GROUP BY`, 한 번 읽어 메모리에서 나누는 방식으로 바꿨습니다(`questionCountsByExam`, `passRulesByExam`, `getAttemptResults`, `getQuestionRows`, `getVisibleQuestions`, `loadMockInputs`/`planMock`, `weeklyDoneCounts`, `linkPredictedGoals`).
- 로그인 사용자 조회(`getCurrentUser`)는 요청마다 한 번만 수행합니다(React `cache`). 레이아웃과 페이지가 같은 세션 조회를 공유합니다.
- 세션 쿠키 캐시(`session.cookieCache`)는 **켜지 않았습니다.** 켜면 로그아웃을 하지 않은 다른 기기, 계정 삭제, 비밀번호 변경으로 인한 세션 해지가 최대 캐시 기간(예: 5분)만큼 늦게 반영되기 때문입니다. 대신 세션 조회 자체는 한 요청에 한 번이고, 그 안에서 DB 왕복은 3번(JWT 키 조회, 세션, 사용자)입니다.

## 개발 순서 (로드맵)

| 단계 | 범위 | 완료 기준 |
|---|---|---|
| **0. 기반** | npm workspaces, `packages/core`(DB, 마이그레이션, zod 스키마, 저장소) | TC-CORE 전부 통과 |
| **1. MCP 서버** | stdio 서버, 도구 9개, 프롬프트 2개 | TC-MCP 전부 통과, Claude Desktop에서 문제 생성·저장 확인 |
| **2. 웹 풀이** | 시험 목록·대시보드, 문제 가져오기, 연습/모의고사, 채점, 오답노트, 통계 | TC-WEB 전부 통과 |
| **3. 요약본 PDF** | 요약본 보기, 인쇄용 CSS, PDF 다운로드 | TC-PDF 통과 |
| **4. BYOK API** | 설정 화면, 사용자 키로 문제 생성 (Anthropic API) | TC-BYOK 통과 (키 없을 때 안내, 응답 검증) |
| 5b. 사용자 계정 | Better Auth 이메일 로그인, 사용자별 데이터 분리, 로컬 MCP는 계정 지정 | TC-AUTH-01~03, TC-MCP-09 |
| 5c. 원격 MCP | Streamable HTTP + OAuth(`@better-auth/oauth-provider`), claude.ai·ChatGPT 커넥터 연결 | TC-REMOTE-01~04 |
| 6. 권한(admin/user) | Better Auth admin 플러그인. 관리자는 `/admin`에서 사용자 관리. 자기 권한·자기 계정 삭제 불가, 마지막 관리자 보호 | TC-AUTH-04~05, TC-ADMIN-01~03, TC-CORE-12 |
| 7. 의미 검색 | 임베딩 기반 RAG (현재는 FTS5 키워드 검색) | 이후 진행 |
| 9. Google 로그인 | Better Auth Google 소셜 로그인(환경 변수가 있을 때만), 암묵적 계정 연결 끔(명시적 연결만), 이메일 인증된 계정에만 ADMIN_EMAILS 적용, /admin 로그인 방식 열 | TC-GOOGLE-01, 02, 04, 05, TC-ADMIN-04~06 (Playwright), TC-GOOGLE-03, TC-GOOGLE-04, TC-ADMIN-09, TC-CORE-13~15 (Vitest). 실제 Google 왕복(로그인 콜백 전체)은 자동 검증 불가, 배포 후 직접 확인 필요 |
| 10. 대시보드·시험 일정 D1 | 마이그레이션 v7(자격증·회차·목표·sync_runs), IT 자격증 8종 시드, 공개 대시보드·일정·자격증 상세·사용 안내, 목표 시험과 D-day, 학습 통계, 관리자 자격증·일정 관리, 학습 공간 이름 변경. 설계: [`docs/DESIGN-dashboard.md`](docs/DESIGN-dashboard.md) | TC-CORE-19~24 (Vitest), TC-DASH-UNIT (Vitest), TC-DASH-01~06 (Playwright). D2(공공데이터 자동 동기화)·D3(과락 채점 등)는 이후 |

## 공용 문제은행 (2단계)

자격증마다 운영자가 관리하는 **공용 문제**가 있습니다. 목표 시험을 등록해 학습 공간이 만들어지면, 그 자격증의 **공개된** 공용 문제가 바로 연습·모의고사·오답노트에 나옵니다. 사용자는 JSON, MCP, API 키 없이 시작할 수 있습니다.

- 공용 문제는 `questions` 테이블의 `scope = 'shared'` 행입니다 (시험 id 없음, 자격증 id 있음). 개인 문제와 같은 테이블이라 응시·답안·오답노트가 같은 방식으로 동작합니다.
- 학습 공간에서 쓸 수 있는 문제 = 그 학습 공간의 개인 문제 + 같은 자격증의 **공개(published)** 공용 문제.
- 초안(draft)과 숨김(hidden)은 사용자에게 보이지 않습니다. 숨긴 문제도 과거 응시 기록에는 그대로 남습니다.
- 사용자는 공용 문제를 수정하거나 지울 수 없습니다 (API 403). 문제 아래 **문제 신고**로 알려줄 수 있고, 같은 문제에 열린 신고는 한 번만 가능합니다(중복은 409 "이미 신고했습니다").
- MCP `list_questions`는 공용 문제도 `source: "shared"`로 함께 보여 줍니다. `save_questions`는 개인 문제만 저장합니다.

### 기본 문제 세트 (seed)

`packages/core/seed/*.json` 파일 하나가 세트 하나입니다. 파일 형식:

```json
{ "cert": "info-processing-engineer", "title": "정보처리기사 필기 기본 세트", "version": 1,
  "license": "출처와 라이선스 표기", "questions": [ { "subject": "...", "type": "multiple_choice", "...": "문제 JSON 형식과 같음" } ] }
```

- `cert`는 자격증 슬러그입니다. 세트 가져오기는 `(cert, version, 문항 번호)`로 중복을 막으므로 다시 가져와도 같은 문제가 두 번 들어가지 않습니다.
- 형식이 맞지 않는 문항은 거절되어 사유와 함께 표시됩니다. 형식이 틀린 파일은 목록에서 건너뛰고 이유를 보여 줍니다.
- E2E 테스트는 `CERTIHELP_SEED_DIR`로 `apps/web/e2e/fixtures/seed`를 가리킵니다. 실제 세트 파일 대신 테스트 전용 픽스처를 씁니다.

### 관리자 흐름: 가져오기 → 검수 → 공개

1. `/admin?tab=bank`에서 자격증을 고릅니다.
2. **기본 문제 세트 가져오기**를 누릅니다. 문제는 **초안**으로 들어갑니다 (사용자에게 보이지 않음).
3. 표에서 문제를 미리보기하거나 **수정**해 내용을 검수합니다. 맞지 않는 문제는 선택해 **숨기기**나 **삭제**합니다 (응시 기록이 있으면 삭제 대신 숨김).
4. 확인한 문제를 선택해 **공개**를 누릅니다. 검수자와 시각이 기록됩니다. 공개된 문제는 그 자격증의 모든 학습 공간에 바로 나타납니다.
5. 사용자가 보낸 **신고**는 아래 "신고 (열린 것)" 목록에 나타납니다. **수정하러 가기**로 문제를 고친 뒤 **해결**을 누릅니다.

## 구현 플로우

### 문제 생성 (MCP, 비용 0원)
1. 사용자가 Claude에 자료(PDF 등)를 첨부하고 "정보처리기사 필기 자료야. 저장하고 DB 과목 문제 20개 만들어줘"라고 요청
2. Claude → `list_exams` / `create_exam` → `add_material`(자료 텍스트 저장)
3. Claude → `search_materials("정규화")`로 근거 확보 → 문제 작성
4. Claude → `save_questions` → 서버가 스키마 검증 → 저장 결과(저장 n개, 거절 m개와 사유) 반환
5. 거절된 문항이 있으면 Claude가 수정해 다시 저장
6. 사용자는 웹 `/exams/[id]`에서 문제 확인 후 풀이

### 풀이와 복습
1. 연습/모의고사 시작 → `attempts` 생성 → 문항 출제(과목 필터, 무작위). 같은 모드의 미완료 응시가 있으면 "이어서 풀기"(답과 타이머 유지) 또는 "새로 시작"(이전 응시 중단) 중 선택
2. 답 제출 → `attempt_answers` 저장 → 채점, 점수 계산
3. 오답노트는 "가장 최근 답이 오답인 문제"를 모아 보여줌
4. Claude에 "내 오답 분석하고 비슷한 문제 만들어줘" → `get_wrong_answers` → 새 문제 `save_questions`

### 요약본
1. Claude → `make_summary` 프롬프트 또는 직접 요청 → `save_summary`(마크다운)
2. 웹에서 요약본을 렌더링하고 "PDF 다운로드" → 인쇄 전용 CSS로 브라우저 PDF 저장

## 테스트 케이스

자동화: `npm test`(core·mcp 단위/통합, Vitest), `npm run e2e`(웹, Playwright).

### TC-CORE (packages/core)
- **TC-CORE-01** 새 DB에서 마이그레이션 실행 시 모든 테이블 생성, 두 번 실행해도 오류 없음
- **TC-CORE-02** 시험 생성·조회·목록, 존재하지 않는 id 조회 시 `null`
- **TC-CORE-03** 올바른 객관식/주관식 문제 검증 통과
- **TC-CORE-04** 잘못된 문제 거절: 보기 1개, `answer` 범위 밖, 빈 질문, 잘못된 type. 거절 사유는 한국어이며 필드명을 포함
- **TC-CORE-05** 문제 일괄 저장 시 유효 문항만 저장되고 거절 문항은 index·사유 반환
- **TC-CORE-06** 자료 저장 시 청크 분할, `search`로 키워드 검색 결과 반환, 다른 시험 자료는 검색되지 않음
- **TC-CORE-07** 응시 생성 → 답안 기록 → 완료 시 점수·정답 수 계산
- **TC-CORE-08** 과목별 통계(문제 수, 푼 수, 정답률) 정확
- **TC-CORE-09** 오답 목록: 최근 답이 오답인 문제만 포함, 이후 맞히면 제외
- **TC-CORE-10** 요약본 저장·조회·목록
- **TC-CORE-12** 역할 조회, 사용자별 개수 목록, 사용자 삭제 시 모든 테이블에서 그 사용자의 행이 0개(FTS 색인 포함), 다른 사용자 데이터는 그대로
- **TC-CORE-13** 콘텐츠 관리(소유자만): 시험 부분 수정, 시험 삭제 시 모든 테이블(FTS 포함)에서 행 0개, 문제 수정은 같은 검증 규칙(한국어 사유)을 따르고 잘못된 수정은 저장되지 않음, 문제 삭제 시 답안 행도 삭제되며 응시의 점수는 유지, 요약본 삭제. 다른 사용자는 모두 거부

- **TC-CORE-19** 서울 날짜: 자정 경계(15:00 UTC)에서 날짜가 바뀌고, UTC 자정에는 같은 서울 날짜, 날짜 덧셈·차이·D-day 표기
- **TC-CORE-20** 접수 상태 계산(고정된 오늘): 접수 중·접수 예정·접수 마감·시험 종료·접수 일정 미정
- **TC-CORE-21** IT 자격증 8종 시드(정보처리기사 과목·문항·시간·합격 기준 등), 회차는 시드하지 않음, 관리자 수정은 재시드로 덮어쓰지 않음, 자격증 입력 검증
- **TC-CORE-22** 회차: 날짜 순서 검사, 수동 입력은 출처 URL 필수, 연도·회차·단계 중복 거절, 최종 확인일 = 저장한 날, 접수 중·예정 목록과 시험 종료 표시
- **TC-CORE-23** 목표 시험: 회차 날짜가 목표일, 학습 공간에 과목·시험 시간·합격 점수 자동 입력, 목표 날짜 검사, 소유자만 변경·삭제, 계정 삭제 시 함께 삭제
- **TC-CORE-24** 학습 통계: 최근 7일(서울 날짜)별 푼 문제·정답률, 취약 과목 Top 3(최소 5문제), 오답 수, 다른 사용자 답안 제외

### TC-MCP (apps/mcp)
- **TC-MCP-01** 서버가 도구 9개와 프롬프트 2개를 노출
- **TC-MCP-02** `create_exam` → `list_exams`에 나타남
- **TC-MCP-03** `add_material` → `search_materials`로 검색됨
- **TC-MCP-04** `save_questions`: 유효 2개 + 무효 1개 → 저장 2, 거절 1(사유 포함), 도구 결과는 오류 아님
- **TC-MCP-05** 존재하지 않는 exam_id로 호출 시 `isError: true`와 안내 메시지
- **TC-MCP-06** `get_stats`, `get_wrong_answers`가 core 데이터와 일치
- **TC-MCP-07** `save_summary` 후 core에서 조회 가능
- **TC-MCP-08** 빌드된 `dist/index.js`를 stdio로 실행해 실제 클라이언트로 `list_exams` 호출 성공
- **TC-MCP-09** 사용자 두 명이 같은 DB를 쓸 때, 사용자 B의 서버는 A의 시험을 목록에서 볼 수 없고 저장도 "찾을 수 없음"(`isError`)으로 거절됨

### TC-WEB (apps/web, Playwright)
- **TC-WEB-01** 메인에서 시험 등록 → 목록에 표시
- **TC-WEB-02** 시험 대시보드에서 문제 JSON 붙여넣기 가져오기 → 문제 수 반영, 잘못된 문항은 오류 표시
- **TC-WEB-03** 연습 모드: 답 선택 → 즉시 정답/오답과 해설 표시
- **TC-WEB-04** 모의고사 모드: 타이머 표시, 문항 번호판으로 이동, 제출 → 결과 페이지 점수 정확
- **TC-WEB-05** 결과 페이지에 합격/불합격과 문항별 해설 표시
- **TC-WEB-06** 오답노트에 틀린 문제만 표시, 다시 맞히면 사라짐
- **TC-WEB-07** 대시보드 과목별 정답률이 풀이 결과와 일치
- **TC-WEB-08** MCP로 저장한 문제(같은 DB)가 웹에 표시
- **TC-WEB-09** 모의고사 새로고침 후 "이어서 풀기": 푼 답이 남고, 타이머는 원래 시작 시각 기준으로 흐르며, 남은 답으로 채점
- **TC-WEB-10** 연습 중 나간 응시는 대시보드에 "이어서 풀기"로 표시, "새로 시작"하면 이전 응시가 최근 목록에서 사라짐
- **TC-WEB-11** JSON 가져오기 거절 사유가 필드명과 함께 한국어로 표시됨 (예: `answer: 정답 번호 7이 보기 범위(0-3)를 벗어났습니다`)

### TC-REMOTE (apps/web, Playwright)
- **TC-REMOTE-01** 토큰 없이 `/api/mcp` 호출 → 401과 `resource_metadata` 헤더. 보호 리소스·인증 서버 메타데이터(PKCE S256, 등록·토큰 엔드포인트) 제공
- **TC-REMOTE-02** 로그인하지 않은 브라우저에서 클라이언트 등록 → 로그인 → 연결 허용 → 토큰 교환 → MCP 도구 9개, `list_exams`에는 본인 시험만 표시
- **TC-REMOTE-03** 원격 MCP의 `create_exam`·`save_questions` 결과가 웹 대시보드에 표시
- **TC-REMOTE-04** 임의 토큰·서명이 바뀐 토큰·ID 토큰(대상이 MCP 주소가 아님)은 401. 연결 거부 시 `error=access_denied`와 같은 state로 돌아옴

### TC-AUTH (apps/web, Playwright)
- **TC-AUTH-01** 로그인하지 않으면 `/`는 `/sign-in`으로 이동, 회원가입 후 `/`에 도착, 로그아웃 후 보호 페이지는 다시 로그인 화면으로 이동
- **TC-AUTH-02** 사용자 B는 사용자 A의 시험 목록에 보이지 않고, A의 시험·응시 페이지는 404, API 쓰기·읽기도 404
- **TC-AUTH-03** 세션 없이 API를 호출하면 401 JSON(한국어 메시지)
- **TC-AUTH-04** 로그인하지 않은 방문자가 회원가입 링크로 가입하면 `/`에 도착하고 상단에 이름과 로그아웃이 보임
- **TC-AUTH-05** 로그인 화면에서 로그인하면 `/`에 도착하고 상단에 이름과 로그아웃이 보임 (로그인 직후 이전 화면에 머무르던 문제 회귀 방지)

### TC-GOOGLE (apps/web, Playwright + Vitest)
Google은 실제로 열지 않습니다. E2E는 더미 `GOOGLE_CLIENT_ID`/`SECRET`으로 서버를 띄우고 `accounts.google.com` 요청을 가로챕니다.
- **TC-GOOGLE-01** 로그인·회원가입 화면에 "Google로 계속하기"가 있고, 누르면 Google 인증 요청(`client_id`, `redirect_uri=…/api/auth/callback/google`, scope `openid email profile`, `state`, PKCE `S256`)으로 이동. `?error=account_not_linked`면 한국어 안내를 보임
- **TC-GOOGLE-02** 원격 MCP 인증 흐름 중 Google 로그인을 누르면 서명된 `oauth_query`가 서버로 전달되고, Google `state` 아래에 그 인증 요청이 저장됨 (콜백이 이어서 처리). 콜백 자체는 Google 토큰 교환이 필요해 실행하지 않음
- **TC-GOOGLE-03** Google 설정이 없으면 버튼·공급자가 없음. 두 값 중 하나만 있어도 꺼짐 (Vitest: `test/google-sign-in.test.ts`, `test/auth-options.test.ts`)
- **TC-GOOGLE-04** 이메일 가입 계정이 있는 주소로 Google 로그인하면 자동 연결하지 않음(`disableImplicitLinking`). 설정에서 명시적으로 연결하는 것만 허용하고, Google 이메일이 계정 이메일과 같아야 함 (Vitest: 연결 옵션, E2E: 안내 문구)
- **TC-GOOGLE-05** 이메일로 로그인한 사용자의 `/settings`에 "Google 계정 연결"이 있고, 누르면 Google 연결 요청(더미 `client_id`)으로 이동

### TC-ADMIN (apps/web, Playwright)
- **TC-ADMIN-01** 관리자는 상단 "관리 페이지" 메뉴로 `/admin`에 들어가 요약과 사용자 표를 봄. 일반 사용자는 `/admin`이 404이고 관리자 API는 403
- **TC-ADMIN-02** 관리자가 새 사용자를 관리자로 올렸다가 되돌림. 자기 자신의 역할은 버튼이 비활성화되고 API도 400
- **TC-ADMIN-03** 시험·문제·응시가 있는 사용자를 관리자가 삭제하면 목록에서 사라지고, 그 사용자의 세션은 로그인 화면으로 보내지며 API는 401
- **TC-ADMIN-04** `ADMIN_EMAILS`에 있지만 이메일·비밀번호로만 가입한(인증되지 않은) 계정은 로그인해도 사용자 그대로, `/api/admin/users`는 403
- **TC-ADMIN-05** 같은 계정의 이메일을 인증 처리한 뒤 다시 로그인하면(세션 생성 시점) 관리자가 됨
- **TC-ADMIN-06** 이메일로 가입한 뒤 Google 계정을 연결한(연결 행이 있는) 목록 계정은 다음 로그인에서 인증된 것으로 기록되고 관리자가 됨 (E2E는 연결 행을 직접 씀)
- **TC-ADMIN-09** (Vitest, web) 새 계정의 관리자 규칙: 인증되고 목록에 있을 때만 관리자 (`test/auth-options.test.ts`)
- **TC-CORE-13** (Vitest, core) `promoteIfListed`: 인증+목록 → 관리자, 미인증 → 그대로, 목록 밖 → 그대로, 이미 관리자 → 강등 없음, 대소문자·공백 무시
- **TC-CORE-14** (Vitest, core) 로그인 방식 매핑: credential → 이메일, google → Google, 둘 다 → 둘 다
- **TC-CORE-15** (Vitest, core) Google 연결 행이 있는 미인증 계정은 이메일 인증으로 기록됨 (비밀번호만 있으면 그대로)

### TC-MANAGE (apps/web, Playwright: 콘텐츠 관리, 소유자만)
- **TC-MANAGE-01** 시험 정보(이름, 과목, 제한시간, 합격 점수)를 수정하면 대시보드와 시험 목록에 반영
- **TC-MANAGE-02** 문제 수정: 정답 번호가 범위를 벗어나면 한국어 사유가 표시되고 저장되지 않음, 올바른 수정은 저장. 문제 삭제 후 문제 수 감소
- **TC-MANAGE-03** 시험 삭제는 시험 이름을 정확히 입력해야 버튼이 켜짐. 삭제 후 목록에서 사라지고 주소는 404
- **TC-MANAGE-04** 요약본 삭제 확인 후 목록으로 돌아가고 목록에서 사라짐

### TC-ACCOUNT (apps/web, Playwright)
- **TC-ACCOUNT-01** 비밀번호 변경: 현재 비밀번호가 틀리면 한국어 오류. 변경 후 이전 비밀번호로는 로그인 실패, 새 비밀번호로는 성공
- **TC-ACCOUNT-02** 계정 삭제: 비밀번호가 틀리면 거부. 삭제 후 로그인 화면으로 이동하고 세션이 없어지며 같은 계정으로 로그인 실패

### TC-BANK (공용 문제은행, 2단계)
- **TC-CORE-BANK** (Vitest, `test/bank.test.ts`): 마이그레이션 v11이 v10 데이터(시험·문제·응시·답안)를 보존, 가용 문제 = 개인 + 공개 공용(초안·숨김·다른 자격증 제외), 공용 문제 수정·삭제는 개인 함수에서 거부, 응시 시작 시 초안 거부, 공용 문제 답안·오답노트(학습 공간별)·과목 통계·취약 과목 (최소 3문제), 관리자 함수는 관리자만, 기본 세트 가져오기 멱등, 신고 중복(409)과 해결, 계정 삭제 시 신고 삭제·검수자 비움
- **TC-BANK-01** 관리자가 기본 세트를 가져오면 초안이고 사용자에게 보이지 않음 → 5개 공개 → 정보처리기사 목표를 등록한 사용자가 "공용 5"를 보고 바로 연습 시작
- **TC-BANK-02** 과목별 연습은 그 과목만 출제, "취약 과목" 옵션은 정답률이 가장 낮은 과목(최소 3문제)을 고름
- **TC-BANK-03** 문제 신고 대화상자, 같은 문제 중복 신고는 "이미 신고했습니다", 관리자 신고 목록에서 확인 후 해결
- **TC-BANK-04** 모의고사(공용 문제)의 결과 페이지에 문항과 신고 버튼이 나오고, 오답노트에 틀린 공용 문제가 나옴
- **TC-BANK-05** 사용자 화면에 공용 문제의 수정·삭제 버튼이 없고, API는 403

### TC-UI (apps/web, Playwright)
- **TC-UI-01** 관리자 상단 메뉴에 "관리 페이지" 링크가 정확히 하나, 일반 사용자에게는 없음. 관리자 표의 헤더가 줄바꿈되지 않음(1280px, 390px), 역할 배지가 한 줄

### TC-SMOKE (apps/web, Playwright → scripts/smoke-prod.mjs)
- **TC-SMOKE-01** 배포 후 점검 스크립트(`scripts/smoke-prod.mjs`)를 로컬 E2E 서버에 대해 실행해 종료 코드 0. 점검 내용은 [`docs/DEPLOY.md`](docs/DEPLOY.md)의 "배포 후 전체 점검"

### TC-PDF
- **TC-PDF-01** 요약본 페이지가 마크다운(제목, 목록, 표)을 렌더링
- **TC-PDF-02** 인쇄용 PDF 생성 시 네비게이션 등 UI가 숨겨지고 한글이 깨지지 않음

### TC-DEPLOY (apps/web, Playwright)
- **TC-DEPLOY-01** 배포 점검 스크립트(`scripts/check-deploy.mjs`)가 실행 중인 서버에서 모든 항목을 통과 (웹 응답, MCP 401 챌린지, 보호 리소스·인증 서버 메타데이터, JWKS, CORS 프리플라이트)

### TC-BYOK
- **TC-BYOK-01** API 키가 없으면 생성 버튼 대신 설정 안내 표시
- **TC-BYOK-02** 키는 localStorage에만 저장되고 서버 DB에는 저장되지 않음
- **TC-BYOK-03** AI 응답(모의)이 스키마 검증을 거쳐 저장되고, 무효 문항은 거절됨

### TC-DASH (대시보드·시험 일정, apps/web)
- **TC-DASH-UNIT** 서울 날짜 기반 표시 문구(접수 기간, 마감·시작 D-n, D-day, 출처 링크 우선순위) — Vitest
- **TC-DASH-01** 로그인 없이 `/`가 접수 일정 섹션, 이용 3단계, 회원가입 안내를 보여주고 로그인으로 보내지 않음. `/schedules`·`/certs/sqld`·`/guide`도 공개
- **TC-DASH-02** 관리자가 관리자 화면에서 SQLD 회차를 추가 → 지금 접수 중에 D-n, 공고 링크와 함께 표시
- **TC-DASH-03** 시험 일정 카드의 이 시험 준비하기 → 목표 시험과 학습 공간 생성, 대시보드 D-day 정확, 학습 공간에 SQLD 과목·시험 시간·합격 점수 자동 입력. 로그아웃 상태는 회원가입 후 같은 페이지로 복귀. `/exams`는 `/study`로 이동
- **TC-DASH-04** API로 답안을 기록하면 최근 7일 푼 문제 수와 오답 수가 정확히 증가
- **TC-DASH-05** `/schedules` 필터: 접수 상태·자격증으로 줄어들고, 초기화로 복귀. 표 열 구성 확인
- **TC-DASH-06** 390px: 메뉴 링크와 제목이 글자 단위가 아니라 단어 단위로 줄바뀜, 가로 스크롤 없음, 일정 카드 상태 배지 한 줄

### TC-PRED (일정 공백 해소, 3단계)
- **TC-CORE-30** 예상 회차 날짜 이동: 52주 이동으로 요일 유지, 기념일에서 3일 넘게 벗어나면 1주 보정, 2월 29일 처리 — `packages/core/test/predict.test.ts` (Vitest)
- **TC-CORE-31** 예상 회차: 작년에 있던 회차만 예상, 올해 공식 회차가 있으면 예상하지 않음, 다음 해는 내년 회차가 있을 때만·지평선 안에서만, 예상끼리 연쇄하지 않음, 종료 30일 초과 제외, 공식 회차가 항상 우선 — `predict.test.ts` (Vitest)
- **TC-CORE-32** 작년 회차로 초안: 날짜 이동, 같은 회차는 건너뜀(덮어쓰지 않음), 초안은 사용자 목록에서 숨김, 저장하면 공개되고 같은 회차 예상이 사라짐 — `predict.test.ts` (Vitest)
- **TC-CORE-33** 예상 회차의 목표: 예상 날짜로 목표 생성, 공식 회차 발표 시 연결(날짜가 바뀌면 알림 저장, 같으면 없음), 두 번 실행해도 무변경, 다른 사용자 목표는 건드리지 않음, 알림 확인, 개인 피드의 `[예상]` — `packages/core/test/predicted-goals.test.ts` (Vitest)
- **TC-CORE-34** 공식 동기화와 예상: 동기화가 공식 회차를 올리면 기다리던 목표가 연결되고 날짜 변경 알림이 저장됨, 관리자 초안은 동기화로 대체되어 공개됨, 두 번째 동기화는 무변경 — `packages/core/test/sync-predicted.test.ts` (Vitest)
- **TC-WEB-PRED** 예상 회차 링크 키·큐넷 링크 판별·달력 막대와 일정 표시 — `apps/web/test/predicted-view.test.ts` (Vitest)
- **TC-PRED-01** 작년 회차만 있을 때 2027년 회차가 일정 목록(예상 배지, 점선, 작년 기준 문구)·달력(사선 막대, 범례)·준비 양식에 나타남 (Playwright)
- **TC-PRED-02** 예상 회차로 목표 등록 → 대시보드에 "예상 D-n". 관리자가 날짜가 다른 공식 회차를 저장하면 두 날짜가 보이는 알림이 뜨고 D-day가 갱신, 확인을 누르면 사라짐 (Playwright)
- **TC-PRED-03** 지난 일정 토글(기본 꺼짐)이 끝난 회차를 최근 순으로 보여 주고, 자격증 페이지의 "지난 회차" 접힘 목록에 나타남 (Playwright)
- **TC-PRED-04** 관리자 "작년 회차로 초안 만들기": 초안은 사용자에게 보이지 않고, 날짜를 넣어 저장하면 공개되며 같은 회차의 예상이 사라짐 (Playwright)
- **TC-PRED-05** 개인 피드에 예상 목표가 `[예상]` 일정으로 들어가고, 예상 회차는 자체 `.ics`를 받을 수 있음 (Playwright)

### TC-SYNC (공식 일정 자동 동기화, packages/core·apps/web)
- **TC-SYNC-01** 큐넷 항목 파싱: 국가기술자격(T)만, 필기·실기 단계, 접수·시험·발표일, 상시·0회는 정기 아님, 날짜 오류는 null — `packages/core/test/qnet.test.ts` (Vitest)
- **TC-SYNC-02** 같은 회차 중복: 가장 이른 접수 기간을 본 접수로, 나머지는 추가 접수. 시험 시작일이 다르면 그 단계를 쓰지 않음 — `qnet.test.ts` (Vitest)
- **TC-SYNC-03** 회차 → 자격증 매핑: 정기 회차만, source_code(`T:기사` 등) 기준 — `qnet.test.ts` (Vitest)
- **TC-SYNC-04** 동기화 DB 동작: 삽입, 두 번째 실행 무변경, 수동 입력 행 보존, 사라진 일정은 유지하고 집계, 페이지 순회, 실패 시 ok=0과 일정 불변, 마이그레이션 백필(관리자 값 보존) — `packages/core/test/sync.test.ts` (Vitest)
- **TC-SYNC-WEB-01~03** 응답 해석(JSON 오류, XML 키 오류·호출 한도), 요청 주소와 키 가림, 출처·추가 접수 표시 — `apps/web/test/qnet-sync.test.ts` (Vitest)
- **TC-SYNC-05 (수동, 배포 후)** CRON_SECRET 없이 `/api/cron/sync-schedules` → 401, 올바른 bearer → 200과 집계, 관리자 "지금 동기화" 성공, 재실행 시 추가 0건

### TC-STAGE·TC-PLAN·TC-MOCK·TC-DAILY (실전 모의고사·오늘의 연습·학습 계획·실기 전환, 4단계)
- **TC-CORE-MOCK** 실전 모의고사 계획: 자격증 과목 순서, 과목별 문항 수(full 20 · quick 5), 문제 부족 보고, 빠른 모의고사 시간 비례(150분 × 25 ÷ 100 = 38분, 최소 10분), 문제 없는 학습 공간의 무작위 출제, 적게 푼 문제 우선 — `packages/core/test/mock-plan.test.ts` (Vitest)
- **TC-CORE-REVIEW** 복습 간격과 오늘의 연습 세트: 최근 답이 틀리면 다음 날 복습, 틀렸다가 맞히면 연속 1회 +3일·2회 +7일·3회 이상 졸업, 복습은 기한이 지난 순서, 세트는 복습 절반 이하·취약 과목 30% 이하·새 문제 과목 순서·중복 없음·같은 날 같은 세트 — `packages/core/test/review.test.ts` (Vitest)
- **TC-CORE-PLAN** 주차별 학습 계획: 월~일(서울) 주 경계, 목표 7일 이내는 실전 대비 한 주, 마지막 2주(3주 이하면 1주)는 실전 대비, 주별 문제 목표는 남은 문제를 남은 주로 나눈 값, 취약 과목 1.5배, 이번 주 완료 수, 지난 목표 날짜 — `packages/core/test/study-plan.test.ts` (Vitest)
- **TC-CORE-STAGE** 필기 → 실기: 실제 실기 회차·예상 회차·날짜 직접 입력 순서로 만들기, 같은 회차 실기 목표가 있으면 그대로 연결(두 번 눌러도 중복 없음), 필기 합격 상태만 가능 — `packages/core/test/next-stage.test.ts` (Vitest)
- **TC-MOCK-01** 정보처리기사 학습 공간: 실전·빠른 모의고사 버튼의 문항 수와 시간, "데이터베이스 구축은 20문항 중 2문항만 출제됩니다 (문제 부족)" 안내, 빠른 모의고사의 과목 묶음(번호판 과목 제목), 과목별 결과 표 (Playwright)
- **TC-DAILY-01** 어제 틀린 문제가 오늘의 연습 세트의 복습 3문항으로 들어가고, 시작 버튼, 세트를 끝내면 "오늘의 연습 완료 ✓" 와 "한 세트 더" (Playwright, 날짜 되돌리기는 테스트에서 DB에 직접 씀)
- **TC-PLAN-01** 목표가 8주 뒤: 8주 목록, 마지막 2주 실전 대비, 이번 주 강조와 과목별 목표(10문항), 두 문제를 풀면 이번 주 진행이 2/10 (Playwright)
- **TC-STAGE-01** 필기 목표를 합격 처리 → "필기 합격을 축하해요!" → 실기 날짜 입력 → 실기 목표와 "정보처리기사 실기" 학습 공간 생성, 다시 요청해도 하나만 (Playwright)

### 관리자: 작년 회차로 초안 만들기

큐넷 연간 시험일정 공고가 나오기 전에는 2027년 회차가 없어 사용자에게 예상 일정만 보입니다. 공고가 나오면 다음 순서로 입력하세요.

1. 관리자 화면 → **자격증·일정** 탭에서 해당 자격증의 **작년 회차로 {올해+1}년 초안 만들기** 버튼을 누릅니다. 작년 회차의 날짜를 1년 뒤로 옮긴 초안이 만들어지고, 이미 있는 회차는 건드리지 않습니다.
2. 초안에는 **초안** 배지가 붙습니다. 초안은 저장하기 전까지 사용자에게 보이지 않으며, 사용자에게는 계속 "예상"으로 보입니다.
3. 공식 공고의 날짜를 확인해 초안의 **수정**을 누르고, 날짜와 출처 주소를 고쳐 **공식 공고 확인 후 저장**을 누릅니다. 저장하면 공개되고, 그 회차를 준비하던 목표는 공식 날짜로 자동 연결되어 날짜가 바뀌었으면 알림이 뜹니다.
4. 큐넷 동기화가 같은 회차를 찾으면 초안을 큐넷 값으로 대체합니다.

## 실행 방법

요구사항: **Node.js 20.9 이상** (Next.js 16 요구사항)

```bash
npm install
npm run build      # MCP 서버 dist 생성 + 웹 빌드
npm run dev        # 웹: http://localhost:3000
```

처음 실행 시 웹에서 회원가입을 하세요. 기존 데이터(계정 도입 전에 만든 시험)는 **첫 번째 가입자에게 귀속**되고, 그 뒤 가입하는 사용자는 빈 상태에서 시작합니다.

환경 변수 (모두 선택):

| 변수 | 설명 |
|---|---|
| `CERTIHELP_DB_URL` | 연결 주소. 기본은 로컬 파일 `file:<저장소>/data/certihelp.db`. 예: `file:C:/Users/admin/certihelp/data/certihelp.db` |
| `TURSO_DATABASE_URL` | 원격 Turso DB 주소 (`libsql://...`). 설정하면 로컬 파일 대신 사용 |
| `TURSO_AUTH_TOKEN` | Turso 인증 토큰 (원격 DB일 때 필요) |
| `BETTER_AUTH_SECRET` | 로그인 세션 서명 키. 배포(Vercel)에서는 필수, 개발 환경에서는 없으면 고정 개발용 키를 씁니다 (경고 출력) |
| `ADMIN_EMAILS` | (선택) 쉼표로 구분한 이메일 목록. **이메일이 인증된 계정**(Google 로그인)이 이 목록에 있으면 관리자가 됨. 로그인할 때마다 확인하며 관리자는 강등하지 않음. 이메일·비밀번호로 가입한 계정은 인증되지 않아 해당 없음. 이후 권한 변경은 `/admin`에서 함 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | (선택) Google 로그인. **둘 다** 있어야 "Google로 계속하기"와 설정의 "Google 계정 연결"이 나옴. 없으면 Google 기능만 빠지고 나머지는 그대로 동작. 콘솔 설정은 [`docs/DEPLOY.md`](docs/DEPLOY.md) 9단계 |
| `BETTER_AUTH_URL` | 웹 앱의 주소. 기본 `http://localhost:3000`. 원격 MCP의 발급자·토큰 대상 주소가 되므로 배포에서 비워 두면 Vercel 운영 도메인(`VERCEL_PROJECT_PRODUCTION_URL`)을 씀. 커스텀 도메인이면 직접 설정 |
| `DATA_GO_KR_SERVICE_KEY` | (선택, 배포에서 필요) 공공데이터포털 일반 인증키(Encoding 값). 큐넷 시험 일정 자동 동기화에 쓰며, 없으면 동기화가 실패로 기록됨. 설정은 [`docs/DEPLOY.md`](docs/DEPLOY.md) 10단계 |
| `CRON_SECRET` | (선택, 배포에서 필요) 일정 동기화 cron 호출의 bearer 비밀값. 없으면 `/api/cron/sync-schedules`는 401 |
| `DATA_GO_KR_BASE_URL` | (선택) 공공데이터포털 API 기본 주소 덮어쓰기. 기본 `https://apis.data.go.kr/B490007/qualExamSchd` |

우선순위: `CERTIHELP_DB_URL` → `TURSO_DATABASE_URL` → `CERTIHELP_DB`(이전 버전의 파일 경로, 그대로 동작) → 기본 파일.

운영 DB(Turso)의 테스트 관리자 계정은 `admin@certihelp.test`입니다. 마이그레이션 v6에서 한 번만 관리자로 지정되며(이후에는 `/admin`에서 관리), 비밀번호는 이 문서에 적지 않습니다. E2E 실행 시에는 `playwright.config.ts`가 `ADMIN_EMAILS`를 E2E 관리자 계정으로 자동 지정하므로 따로 설정할 필요가 없습니다.

테스트:

```bash
npm test           # core + mcp 단위/통합 테스트 (Vitest)
npm run typecheck
npm run e2e        # 웹 E2E (Playwright, 처음 한 번: npx playwright install chromium)
```

### CI (GitHub Actions)

[`.github/workflows/ci.yml`](.github/workflows/ci.yml)은 pull request와 `main` 푸시마다 Ubuntu, Node 22에서 `npm ci`, 타입 검사, `npm test`, Chromium 설치, `npm run e2e`를 실행합니다. 같은 브랜치의 새 실행이 시작되면 이전 실행은 취소됩니다. E2E가 실패하면 Playwright HTML 리포트와 `test-results`를 아티팩트(`playwright-report`)로 올립니다. 배포 전후 사용자 흐름 점검은 CI가 아니라 [`docs/DEPLOY.md`](docs/DEPLOY.md)의 `scripts/smoke-prod.mjs`로 합니다.

MCP 서버는 DB의 계정 하나를 대신합니다. 계정이 여러 개면 `CERTIHELP_USER_EMAIL`을 지정하세요. 연결 방법은 [`apps/mcp/README.md`](apps/mcp/README.md)를 참고하세요.

## 진행 현황

| 단계 | 상태 | 검증 |
|---|---|---|
| 0. 기반 (core) | ✅ 완료 | TC-CORE-01~12 (Vitest) |
| 1. MCP 서버 | ✅ 완료 | TC-MCP-01~09 (Vitest 26개) + 빌드된 서버로 실제 흐름 확인 |
| 2. 웹 풀이 | ✅ 완료 | TC-WEB-01~11 (Playwright) |
| 3. 요약본 PDF | ✅ 완료 | TC-PDF-01~02 |
| 4. BYOK API | ✅ 완료 | TC-BYOK-01~04 (모의 Anthropic 서버) |
| 5b. 사용자 계정 | ✅ 완료 | TC-AUTH-01~03, TC-MCP-09 |
| 5c. 원격 MCP | ✅ 완료 (엔드포인트·OAuth 흐름 자동 검증) | TC-REMOTE-01~04 (Playwright). 실제 claude.ai·ChatGPT 연결은 배포 후 직접 확인 필요 |
| 5d. 배포 준비 | ✅ 완료 (배포 확인 대기) | TC-DEPLOY-01 (`scripts/check-deploy.mjs`). 빌드가 DB에 접근하지 않음. 실제 Vercel 배포와 커넥터 연결은 [`docs/DEPLOY.md`](docs/DEPLOY.md)대로 진행 후 확인 |
| 6. 권한(admin/user) | ✅ 완료 | TC-AUTH-04~05, TC-ADMIN-01~03, TC-CORE-12 (Playwright, Vitest) |
| 7. 의미 검색 | 예정 | |
| 8. 콘텐츠 관리·계정·CI | ✅ 완료 | TC-MANAGE-01~04, TC-ACCOUNT-01~02, TC-UI-01, TC-SMOKE-01 (Playwright), core 콘텐츠 관리 테스트 (Vitest), GitHub Actions `ci.yml` |
| 10. 대시보드·시험 일정 D1 | ✅ 완료 (배포 확인 전) | TC-CORE-19~24, TC-DASH-UNIT (Vitest), TC-DASH-01~06 (Playwright). 설계: [`docs/DESIGN-dashboard.md`](docs/DESIGN-dashboard.md). D3(과락 채점·모의고사 등)는 예정 |
| 11. 공식 일정 자동 동기화 (D2) | ✅ 구현 (배포 확인 전) | TC-SYNC-01~04, TC-SYNC-WEB-01~03 (Vitest). 실제 공공데이터 API로 2026·2027 항목을 읽어 동기화하고 재실행 무변경을 확인. 설정: [`docs/DEPLOY.md`](docs/DEPLOY.md) 10단계. TC-SYNC-05는 배포 후 수동 확인 |
| 12. 공용 문제은행 (2단계) | ✅ 완료 (배포 확인 전) | TC-CORE-BANK (Vitest, 마이그레이션 v11 포함), TC-BANK-01~05 (Playwright). 기본 세트 파일: `packages/core/seed/` (JSON, 문제 은행 설명은 위 "공용 문제은행" 절). 실제 기본 세트 내용의 검수는 운영자가 관리자 화면에서 진행 |
| 13. 일정 공백 해소 (3단계) | ✅ 구현 (실제 데이터 확인 보류) | TC-CORE-30~34, TC-WEB-PRED (Vitest), TC-PRED-01~05 (Playwright, 한 묶음으로 실행). 작년 회차로 예상 일정을 계산하고, 공식 회차가 나오면 목표가 자동으로 연결됨. 관리자 방법은 아래 "관리자: 작년 회차로 초안 만들기" 참고. 실제 공공데이터 API 확인은 네트워크 제한으로 보류 |
| 14. 실전 모의고사·오늘의 연습·학습 계획·실기 전환 (4단계) | ✅ 구현 (배포 확인 전) | TC-CORE-MOCK, TC-CORE-REVIEW, TC-CORE-PLAN, TC-CORE-STAGE (Vitest, 마이그레이션 v13 포함), TC-MOCK-01, TC-DAILY-01, TC-PLAN-01, TC-STAGE-01 (Playwright). 실전 모의고사는 자격증의 과목별 문항 수와 시간을 따르고, 오늘의 연습은 복습·취약 과목·새 문제로 구성됩니다. 학습 계획은 `/goals/[id]/plan`. |

### 알려진 한계 (개선 예정)
- PDF 한글 글꼴은 사용자 PC에 설치된 글꼴(맑은 고딕 등)을 사용
- 문제를 수정해도 과거 응시의 답안 정오(`is_correct`)는 그대로 둠. 오답노트는 "가장 최근 답" 기준이라 수정 뒤의 새 답부터 반영됨
- Vercel은 배포마다 운영 도메인 외에 배포별·브랜치별 주소를 줍니다. 운영 환경에서 이 주소로 들어오면 `apps/web/proxy.ts`가 운영 주소(`BETTER_AUTH_URL`)로 308 이동시킵니다. 이동하지 않으면 로그인 origin 검사(`Invalid origin`)에 걸리기 때문입니다. 미리보기 배포는 `VERCEL_URL`·`VERCEL_BRANCH_URL`을 Better Auth `trustedOrigins`에 넣어 자기 주소에서 로그인할 수 있습니다(`apps/web/lib/origin.ts`). OAuth 발급자와 MCP 리소스 주소는 항상 `BETTER_AUTH_URL`입니다.
- 계정 삭제는 데이터를 먼저 지우고 계정 행을 나중에 지움. 계정 행 삭제가 실패하면 데이터만 지워진 계정이 남으며, 같은 계정으로 다시 시도할 수 있음
- 마지막 관리자의 계정 삭제 차단은 서버 코드(`apps/web/lib/auth.ts`의 `beforeDelete`)에만 있고 E2E로는 검증하지 않음 (E2E 실행 중 관리자가 한 명뿐이라 다른 테스트를 깨뜨릴 수 있음)
- 배포 후 점검(`scripts/smoke-prod.mjs`)이 만든 OAuth 클라이언트(`스모크 커넥터 …`)는 삭제되지 않고 관리자 계정에 남음

## 주의 사항

- 기출문제·유료 교재는 저작권이 있습니다. 업로드 자료는 사용자 본인만 쓰는 것을 전제로 합니다. 사용자별 데이터는 core에서 소유권을 검사하지만, 공개 서비스로 전환하기 전에는 별도 보안 점검이 필요합니다.
- BYOK API 키는 브라우저에만 저장되며, 문제 생성 요청 시에만 서버 라우트를 거쳐 AI 제공자에게 전달되고 저장되지 않습니다.
