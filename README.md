# CertiHelp — AI 자격증 시험 준비 도우미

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
| `questions` | id, exam_id, subject, type, question, choices(JSON), answer, explanation, difficulty, source_ref, created_by(mcp/api/import), created_at |
| `attempts` | id, exam_id, mode(practice/mock), started_at, finished_at, score, total |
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
| `/` | 시험 목록, 시험 등록 |
| `/exams/[id]` | 시험 대시보드: 과목별 문제 수, 정답률, 최근 응시 기록, 문제 JSON 가져오기 |
| `/exams/[id]/solve?mode=practice` | 연습 모드: 한 문제씩 풀고 즉시 정답·해설 확인 |
| `/exams/[id]/solve?mode=mock` | 모의고사 모드: CBT 형식(타이머, 문항 번호판, 답안 표시, 제출 후 일괄 채점) |
| `/attempts/[id]` | 채점 결과: 점수, 합격 여부, 문항별 정오와 해설 |
| `/exams/[id]/wrong` | 오답노트: 틀린 문제만 다시 풀기 |
| `/exams/[id]/summaries` | 요약본 목록·보기, PDF 다운로드 (브라우저 인쇄 기반) |
| `/sign-in`, `/sign-up` | 이메일·비밀번호 로그인과 회원가입. 모든 화면과 API는 로그인이 필요하며, 시험·응시·문제·요약본은 소유자만 볼 수 있음 |
| `/consent` | 원격 MCP 연결 허용 화면 (OAuth 동의). 로그인된 사용자만 열림 |
| `/settings` | (선택) BYOK API 키 설정 — 키는 브라우저 localStorage에만 저장, 서버 DB에는 저장하지 않음 |
| `/admin` | 관리자 전용 (그 외 사용자는 404). 사용자 수·시험 수·문제 수·응시 수 요약과 사용자 목록: 역할 변경(user↔admin), 삭제. 시험 내용은 보이지 않음(개수만) |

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

### TC-ADMIN (apps/web, Playwright)
- **TC-ADMIN-01** 관리자는 상단 "관리자" 메뉴로 `/admin`에 들어가 요약과 사용자 표를 봄. 일반 사용자는 `/admin`이 404이고 관리자 API는 403
- **TC-ADMIN-02** 관리자가 새 사용자를 관리자로 올렸다가 되돌림. 자기 자신의 역할은 버튼이 비활성화되고 API도 400
- **TC-ADMIN-03** 시험·문제·응시가 있는 사용자를 관리자가 삭제하면 목록에서 사라지고, 그 사용자의 세션은 로그인 화면으로 보내지며 API는 401

### TC-PDF
- **TC-PDF-01** 요약본 페이지가 마크다운(제목, 목록, 표)을 렌더링
- **TC-PDF-02** 인쇄용 PDF 생성 시 네비게이션 등 UI가 숨겨지고 한글이 깨지지 않음

### TC-DEPLOY (apps/web, Playwright)
- **TC-DEPLOY-01** 배포 점검 스크립트(`scripts/check-deploy.mjs`)가 실행 중인 서버에서 모든 항목을 통과 (웹 응답, MCP 401 챌린지, 보호 리소스·인증 서버 메타데이터, JWKS, CORS 프리플라이트)

### TC-BYOK
- **TC-BYOK-01** API 키가 없으면 생성 버튼 대신 설정 안내 표시
- **TC-BYOK-02** 키는 localStorage에만 저장되고 서버 DB에는 저장되지 않음
- **TC-BYOK-03** AI 응답(모의)이 스키마 검증을 거쳐 저장되고, 무효 문항은 거절됨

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
| `ADMIN_EMAILS` | (선택) 쉼표로 구분한 이메일 목록. 가입할 때 이 이메일이면 관리자 권한을 받음. 이미 있는 계정의 권한은 바꾸지 않으며, 이후 권한 변경은 `/admin`에서 함 |
| `BETTER_AUTH_URL` | 웹 앱의 주소. 기본 `http://localhost:3000`. 원격 MCP의 발급자·토큰 대상 주소가 되므로 배포에서 비워 두면 Vercel 운영 도메인(`VERCEL_PROJECT_PRODUCTION_URL`)을 씀. 커스텀 도메인이면 직접 설정 |

우선순위: `CERTIHELP_DB_URL` → `TURSO_DATABASE_URL` → `CERTIHELP_DB`(이전 버전의 파일 경로, 그대로 동작) → 기본 파일.

운영 DB(Turso)의 테스트 관리자 계정은 `admin@certihelp.test`입니다. 마이그레이션 v6에서 한 번만 관리자로 지정되며(이후에는 `/admin`에서 관리), 비밀번호는 이 문서에 적지 않습니다. E2E 실행 시에는 `playwright.config.ts`가 `ADMIN_EMAILS`를 E2E 관리자 계정으로 자동 지정하므로 따로 설정할 필요가 없습니다.

테스트:

```bash
npm test           # core + mcp 단위/통합 테스트 (Vitest)
npm run typecheck
npm run e2e        # 웹 E2E (Playwright, 처음 한 번: npx playwright install chromium)
```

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

### 알려진 한계 (개선 예정)
- PDF 한글 글꼴은 사용자 PC에 설치된 글꼴(맑은 고딕 등)을 사용

## 주의 사항

- 기출문제·유료 교재는 저작권이 있습니다. 업로드 자료는 사용자 본인만 쓰는 것을 전제로 합니다. 사용자별 데이터는 core에서 소유권을 검사하지만, 공개 서비스로 전환하기 전에는 별도 보안 점검이 필요합니다.
- BYOK API 키는 브라우저에만 저장되며, 문제 생성 요청 시에만 서버 라우트를 거쳐 AI 제공자에게 전달되고 저장되지 않습니다.
