# CertiHelp 배포 가이드 (Vercel + Turso)

Vercel에 웹 앱을 올리고, 데이터베이스는 Turso(호스팅 libSQL)를 씁니다. 배포가 끝나면 claude.ai와 ChatGPT에 원격 MCP 커넥터로 연결할 수 있습니다.

## 1. Turso 데이터베이스 만들기

1. [turso.tech](https://turso.tech)에 가입합니다.
2. CLI를 설치하고 로그인합니다.

```bash
brew install tursodatabase/tap/turso   # macOS. Windows/Linux는 https://docs.turso.tech/cli/installation 참고
turso auth login
```

3. DB를 만듭니다. 대시보드(Databases → Create database)에서 만들면 지역을 고를 수 있으니, 한국과 가까운 도쿄(Tokyo) 지역을 고르세요. CLI로 만들 때:

```bash
turso db create certihelp
```

4. 접속 주소와 토큰을 확인합니다. 두 값을 메모해 두세요.

```bash
turso db show certihelp --url
turso db tokens create certihelp
```

- 주소: `libsql://certihelp-<계정>.turso.io` 형식 → `TURSO_DATABASE_URL`
- 토큰: 긴 문자열 → `TURSO_AUTH_TOKEN`

Turso 대시보드(Databases → Create database)에서 같은 작업을 할 수 있습니다.

## 2. 비밀 키 만들기 (`BETTER_AUTH_SECRET`)

로그인 세션과 토큰 서명에 쓰는 키입니다. 한 번 만들어 안전한 곳에 보관하세요.

macOS / Linux:

```bash
openssl rand -base64 32
```

Windows PowerShell:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes)
```

## 3. Vercel 프로젝트 만들기

1. Vercel에서 **Add New → Project**를 누르고 GitHub 저장소 `leesumin7766/certihelp`를 Import합니다.
2. 설정 화면에서 다음을 지정합니다.
   - **Framework Preset**: Next.js (자동 선택됨)
   - **Root Directory**: `apps/web` (Edit 버튼으로 선택)
   - **Include files outside the root directory**: 켜 둡니다. 워크스페이스 패키지(`packages/core`, `apps/mcp`)를 읽어야 하므로 필요합니다.
3. **Environment Variables**에 다음을 추가합니다.

| 이름 | 값 |
|---|---|
| `TURSO_DATABASE_URL` | 1단계의 주소 (`libsql://...`) |
| `TURSO_AUTH_TOKEN` | 1단계의 토큰 |
| `BETTER_AUTH_SECRET` | 2단계의 키 |
| `BETTER_AUTH_URL` | (선택) 배포 주소. 예: `https://certihelp.example.com`. 끝에 `/`를 붙이지 않습니다. |
| `ADMIN_EMAILS` | (선택) 관리자로 가입시킬 이메일을 쉼표로 구분해 적습니다. 예: `me@example.com`. 가입할 때만 적용되며, 이미 가입한 계정은 웹의 `/admin` 페이지에서 바꿉니다. |

`BETTER_AUTH_URL`을 비워 두면 Vercel의 운영 도메인(예: `https://certihelp.vercel.app`)을 자동으로 씁니다. 그래서 첫 배포에는 넣지 않아도 됩니다. **커스텀 도메인**을 연결했거나 주소를 고정하고 싶을 때만 넣고, **Deployments → Redeploy**로 다시 배포하세요.

4. **Project Settings → General → Node.js Version**을 `22.x`로 설정합니다. (요구 사항: Node.js 20.9 이상)
5. 브랜치: 현재 작업 브랜치는 `claude/mvp`입니다. **Project Settings → Git → Production Branch**를 `claude/mvp`로 바꾸거나, `claude/mvp`를 `main`에 병합한 뒤 `main`을 Production Branch로 쓰세요.
6. **Deploy**를 누릅니다.

## 4. 첫 실행

- 테이블은 첫 요청 때 자동으로 만들어집니다(마이그레이션). 따로 실행할 명령은 없습니다.
- 배포 주소를 열고 **회원가입**을 합니다. 빈 DB에서 처음 가입한 계정이 첫 사용자가 되며, 기존 데이터가 없으므로 아무것도 넘겨받지 않습니다.
- 그 뒤에 가입하는 사용자는 빈 상태에서 시작합니다.

## 5. 배포 점검

저장소를 받은 컴퓨터에서 실행합니다. 원격 MCP 엔드포인트, 인증 메타데이터, JWKS, CORS를 차례로 확인하고, 실패한 항목이 있으면 종료 코드 1로 끝납니다.

```bash
node scripts/check-deploy.mjs https://<배포 도메인>
```

모든 줄이 `PASS`이면 다음 단계로 갑니다.

### 배포 후 전체 점검

`scripts/check-deploy.mjs`는 엔드포인트만 봅니다. 사용자 흐름까지 확인하려면 `scripts/smoke-prod.mjs`를 실행합니다. 임시 계정을 화면에서 가입하고, 관리자 계정으로 시험을 만들어 문제를 가져오고, 연습·모의고사를 풀고, 결과·오답노트·요약본(표, PDF)·BYOK 안내를 보고, 원격 MCP 연결(OAuth, 도구 9개, `save_questions`)을 확인합니다. 마지막에 만든 시험과 임시 계정을 지우고, 지운 계정의 세션이 더 이상 동작하지 않는지 봅니다.

```bash
# macOS / Linux
cd certihelp && npm ci && npx playwright install chromium
BASE_URL=https://<배포 도메인> \
SMOKE_ADMIN_EMAIL=<관리자 이메일> SMOKE_ADMIN_PASSWORD='<관리자 비밀번호>' \
node scripts/smoke-prod.mjs
```

```powershell
# Windows (PowerShell)
$env:BASE_URL = "https://<배포 도메인>"
$env:SMOKE_ADMIN_EMAIL = "<관리자 이메일>"
$env:SMOKE_ADMIN_PASSWORD = "<관리자 비밀번호>"
node scripts/smoke-prod.mjs
```

- 단계마다 `PASS` 또는 `FAIL`을 한 줄씩 출력하고, 실패하면 종료 코드 1로 끝납니다. 실패해도 정리 작업(시험·임시 계정 삭제)은 시도합니다.
- 관리자 비밀번호는 명령 기록에 남지 않도록 환경 변수로만 넘기세요. 스크립트는 비밀번호를 출력하지 않습니다.
- 회원가입과 로그인은 서버 제한(10초에 3회) 때문에 11초 간격으로 호출합니다. 전체 실행은 1~2분 걸립니다.
- 프록시가 필요하면 `HTTPS_PROXY`를 설정하세요. `NO_PROXY`에 있는 호스트와 `localhost`는 프록시를 거치지 않습니다.
- 원격 MCP 점검으로 만든 OAuth 클라이언트(`스모크 커넥터 …`)는 삭제되지 않고 관리자 계정에 남습니다. 필요하면 확인 후 정리하세요.
- 로컬에서 같은 스크립트를 돌려 보려면 `apps/web`에서 `npx playwright test e2e/tc-smoke-01.spec.ts`를 실행합니다 (TC-SMOKE-01, 로컬 E2E 서버와 E2E 관리자 계정을 사용).

## 6. claude.ai / ChatGPT 연결

**claude.ai**

1. 설정 → 커넥터 → **커스텀 커넥터 추가**
2. MCP 주소 입력: `https://<배포 도메인>/api/mcp`
3. 로그인 → 연결 **허용**

**ChatGPT**

1. 설정 → 앱/커넥터 → **개발자 모드** 켜기
2. 같은 MCP 주소로 커넥터 추가 → 로그인 → 허용

Claude Desktop은 claude.ai와 같은 커넥터 목록을 씁니다. 데스크톱 앱에서 커넥터를 추가하면 claude.ai 쪽에도 나타납니다.

## 7. 알아 둘 점

- **미리보기(Preview) 배포는 주소가 다릅니다.** 로그인과 OAuth는 운영 도메인(`BETTER_AUTH_URL`, 비워 두면 Vercel 운영 도메인)에서만 동작합니다. 미리보기 주소로는 연결하지 마세요.
- **도메인을 바꾸면** `BETTER_AUTH_URL`을 새 주소로 고치고 다시 배포한 뒤, 커넥터를 삭제하고 새 주소로 다시 연결해야 합니다.
- **BYOK**(설정 화면의 본인 API 키)는 배포에서도 그대로 동작합니다. 키는 브라우저 localStorage에만 저장됩니다.
- **무료 요금제**: Vercel Hobby와 Turso 무료 플랜으로 개인 사용은 충분합니다. 사용량 한도는 각 서비스 대시보드에서 확인하세요.

## 8. 문제 해결

| 증상 | 원인과 해결 |
|---|---|
| 첫 요청에서 500 오류 | 환경 변수가 빠졌거나 잘못됨. Vercel의 Environment Variables를 확인한 뒤 Redeploy. Vercel 함수 로그에 원인이 나옵니다. |
| 빌드 로그에 `BETTER_AUTH_URL is not set` | Vercel이 운영 도메인을 알려 주지 못한 경우(드묾). `BETTER_AUTH_URL`에 배포 주소를 넣고 Redeploy. |
| 로그인 후 로그인 화면으로 계속 돌아감 | `BETTER_AUTH_URL`과 실제 접속 주소가 다름(`http`와 `https`, 미리보기 주소, `www` 유무). 두 값을 정확히 맞추세요. |
| 커넥터가 "인증 실패"라고 함 | `https://<배포 도메인>/.well-known/oauth-protected-resource`의 `resource` 값이 `https://<배포 도메인>/api/mcp`와 같은지 확인. 다르면 `BETTER_AUTH_URL`을 고치고 재배포한 뒤 커넥터를 다시 추가. |
| `check-deploy.mjs`의 FAIL 항목 | 실패 문구를 보고 위 항목을 확인. `GET /`이 500이면 환경 변수, 401 항목이 실패하면 배포 주소와 `/api/mcp` 경로를 확인. |
| 회원가입은 되는데 데이터가 안 보임 | 다른 계정으로 로그인했는지 확인. 데이터는 계정별로 나뉩니다. |
