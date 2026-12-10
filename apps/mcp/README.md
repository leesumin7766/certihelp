# @certihelp/mcp

CertiHelp MCP 서버 (stdio). Claude Desktop이나 Claude Code에서 시험 등록, 자료 저장·검색, 문제 생성·저장, 통계·오답 조회, 요약본 저장을 도구로 사용합니다.

## 빌드와 테스트

저장소 루트에서:

```bash
npm install
npm run build -w @certihelp/mcp     # dist/index.js 생성
npm test -w @certihelp/mcp          # 빌드 후 TC-MCP-01~09 실행
npm run typecheck -w @certihelp/mcp
```

DB는 libSQL(`@libsql/client`)로 엽니다. 연결 주소는 환경 변수로 지정합니다.

| 변수 | 설명 |
|---|---|
| `CERTIHELP_USER_EMAIL` | 이 서버가 대신할 계정의 이메일. 계정이 하나뿐이면 생략할 수 있고, 여러 개면 필수입니다 |
| `CERTIHELP_DB_URL` | 연결 주소. 로컬 파일이면 `file:` 주소 (예: `file:C:/Users/admin/certihelp/data/certihelp.db`) |
| `TURSO_DATABASE_URL` | Turso 원격 DB 주소 (`libsql://...`). 원격을 쓸 때 |
| `TURSO_AUTH_TOKEN` | Turso 인증 토큰 (원격일 때만) |
| `CERTIHELP_DB` | (이전 버전 호환) 파일 경로. 그대로 동작하며, 새 설정에서는 `CERTIHELP_DB_URL`을 쓰세요 |

모두 없으면 저장소의 `data/certihelp.db`를 사용합니다. 웹 앱과 MCP 서버가 같은 파일을 공유할 수 있습니다.

### 계정 선택

MCP 서버의 모든 시험·자료·문제·요약본은 계정에 속합니다. 서버는 시작할 때 계정을 하나 고릅니다.

1. `CERTIHELP_USER_EMAIL`이 있으면 그 이메일의 계정을 사용합니다 (없으면 오류로 종료).
2. 없으면 계정이 하나뿐일 때 그 계정을 사용합니다.
3. 계정이 없거나 여러 개인데 `CERTIHELP_USER_EMAIL`이 없으면 오류 메시지를 stderr에 쓰고 종료합니다.

**처음 한 번은 웹 앱(`npm run dev`, http://localhost:3000)에서 회원가입하세요.** 계정 도입 전에 만든 기존 시험은 첫 번째 가입자에게 귀속됩니다.

## Claude Desktop 연결

`claude_desktop_config.json`에 추가합니다 (Windows 경로 예시):

```json
{
  "mcpServers": {
    "certihelp": {
      "command": "node",
      "args": ["C:\\Users\\admin\\certihelp\\apps\\mcp\\dist\\index.js"],
      "env": {
        "CERTIHELP_DB_URL": "file:C:/Users/admin/certihelp/data/certihelp.db",
        "CERTIHELP_USER_EMAIL": "me@example.com"
      }
    }
  }
}
```

설정을 저장한 뒤 Claude Desktop을 재시작합니다. 도구 목록에 `certihelp`의 도구 9개가 보이면 연결된 것입니다.

## Claude Code 연결

```bash
claude mcp add certihelp -- node apps/mcp/dist/index.js
```

DB 경로를 바꾸려면 환경 변수를 함께 지정합니다.

```bash
claude mcp add certihelp --env CERTIHELP_DB_URL=file:/path/to/certihelp.db --env CERTIHELP_USER_EMAIL=me@example.com -- node apps/mcp/dist/index.js
```

## 제공 도구

| 도구 | 설명 |
|---|---|
| `list_exams` | 시험 목록 |
| `create_exam` | 시험 등록 |
| `add_material` | 자료 텍스트 저장 (검색용 청크 분할) |
| `search_materials` | 자료 키워드 검색 |
| `save_questions` | 문제 일괄 저장 (항목별 검증, 거절 사유 반환) |
| `list_questions` | 문제 조회 |
| `get_stats` | 과목별 문제 수, 풀이 수, 정답률 |
| `get_wrong_answers` | 최근 오답 목록 (해설 포함) |
| `save_summary` | 요약본(마크다운) 저장 |

프롬프트: `generate_questions` (시험·과목·개수 지정, 자료 검색 후 문제 생성·저장), `make_summary` (자료를 요약해 저장).

## 예시 대화

> 사용자: 정보처리기사 필기 자료야. 이 자료로 DB 과목 문제 20개 만들어서 저장해줘. (자료 첨부)

Claude의 진행 (도구 호출 순서):

1. `list_exams` → 시험이 없으면 `create_exam`으로 "정보처리기사 필기" 등록
2. `add_material` → 첨부 자료를 텍스트로 저장
3. `search_materials` (예: "정규화", "트랜잭션") → 근거 문단 확보
4. 근거를 바탕으로 문제 20개 작성 후 `save_questions` 호출
5. 응답 예: `{"saved": 18, "rejected": [{"index": 4, "error": "choices must have 2-6 items (got 1)"}, ...]}` → 거절된 문항만 고쳐서 다시 저장
6. 최종 답변: "문제 20개를 저장했습니다. 웹 `/exams/[id]`에서 풀어 볼 수 있습니다."

나중에 "내 오답 분석하고 비슷한 문제 만들어줘"라고 하면 `get_wrong_answers`로 틀린 문제와 해설을 가져와 새 문제를 `save_questions`로 저장합니다.
