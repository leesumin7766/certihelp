# CertiHelp 배포 가이드 (Vercel + Turso)

Vercel에 웹 앱을 올리고, 데이터베이스는 Turso(호스팅 libSQL)를 씁니다. 배포가 끝나면 claude.ai와 ChatGPT에 원격 MCP 커넥터로 연결할 수 있습니다.

## 1. Turso 데이터베이스 만들기

1. [turso.tech](https://turso.tech)에 가입합니다.
2. CLI를 설치하고 로그인합니다.

```bash
brew install tursodatabase/tap/turso   # macOS. Windows/Linux는 https://docs.turso.tech/cli/installation 참고
turso auth login
```

3. DB를 만듭니다. 대시보드(Databases → Create database)에서 만들면 지역을 고를 수 있으니, 한국과 가까운 도쿄(Tokyo, `aws-ap-northeast-1`) 지역을 고르세요. 웹 서버는 `apps/web/vercel.json`의 `"regions": ["hnd1"]`로 같은 도쿄에서 실행됩니다. **DB 지역을 바꾸면 이 값도 그 지역에 맞추세요.** 서버와 DB가 다른 대륙에 있으면 DB 왕복마다 0.2초가 더해져 페이지가 1~3초씩 느려집니다. CLI로 만들 때:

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
| `ADMIN_EMAILS` | (선택) 관리자로 만들 이메일을 쉼표로 구분해 적습니다. 예: `me@example.com`. **이메일이 인증된 계정**(Google로 로그인한 계정)에만 적용되며, 이메일·비밀번호로 가입한 계정에는 적용되지 않습니다. 자세한 내용은 아래 9단계. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | (선택) Google 로그인. 두 값을 모두 넣어야 "Google로 계속하기" 버튼이 나옵니다. 설정 방법은 [9. Google 로그인 설정](#9-google-로그인-설정-선택) |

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
| 가입·로그인 시 "이 주소에서는 로그인할 수 없습니다" 또는 `Invalid origin` | 미리보기·브랜치 주소(`certihelp-git-main-….vercel.app`, `certihelp-<해시>-….vercel.app`)로 접속한 경우. 운영 주소(`BETTER_AUTH_URL`, 예: `https://certihelp.vercel.app`)로 접속하세요. Vercel은 한 배포를 운영 도메인 외에도 여러 주소로 제공하며, 운영 환경에서는 이 주소들로 들어오면 운영 주소로 자동 이동(308)합니다. 미리보기 배포는 자기 주소에서도 로그인할 수 있습니다. |
| 회원가입은 되는데 데이터가 안 보임 | 다른 계정으로 로그인했는지 확인. 데이터는 계정별로 나뉩니다. |

## 9. Google 로그인 설정 (선택)

Google 계정으로 가입하고 로그인할 수 있게 합니다. `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`을 **둘 다** 넣은 배포에서만 "Google로 계속하기" 버튼이 보입니다. 둘 중 하나라도 없으면 버튼도, 설정의 "Google 계정 연결"도 나오지 않고 나머지는 그대로 동작합니다.

이 절의 콘솔 화면 이름은 2026년 말 기준입니다. Google 콘솔은 **Google Auth Platform**(Branding, Audience, Clients 메뉴)으로 바뀌었습니다. 예전 화면은 **APIs & Services → OAuth consent screen**과 **Credentials**입니다. 두 화면의 설정 항목은 같습니다.

### 9-1. 프로젝트 만들기

1. [Google Cloud Console](https://console.cloud.google.com)에 본인 Google 계정으로 들어갑니다.
2. 상단의 프로젝트 선택 메뉴 → **새 프로젝트** → 이름 `certihelp` → **만들기**. 만든 뒤 그 프로젝트가 선택되어 있는지 확인합니다.

### 9-2. 동의 화면 (OAuth consent screen)

**Google Auth Platform 화면** 기준:

1. 왼쪽 메뉴 **Google Auth Platform → 시작하기**(또는 Branding)에서 다음을 입력합니다.
   - 앱 이름: `CertiHelp`
   - 사용자 지원 이메일: 본인 Gmail
   - 개발자 연락처 이메일: 본인 Gmail
   - 저장 후 약관에 동의합니다.
2. **Audience**(대상) 메뉴에서 사용자 유형을 **External**(외부)로 고릅니다. Google Workspace 조직 계정만 쓸 거라면 Internal도 가능하지만, 이 가이드는 External을 기준으로 합니다.
3. **Data Access**(데이터 액세스) → **Add or remove scopes**(범위 추가 또는 삭제)에서 다음 세 가지를 고르고 저장합니다.
   - `openid`
   - `.../auth/userinfo.email` (이메일 주소, 화면에는 `email`로 보일 수 있음)
   - `.../auth/userinfo.profile` (프로필, 화면에는 `profile`로 보일 수 있음)
   이 세 범위는 민감하거나 제한된 범위가 아니므로 Google 검증 제출이 필요 없습니다.

**예전 화면(APIs & Services) 기준:** **APIs & Services → OAuth consent screen**에서 User Type `External`, 앱 이름, 지원 이메일, 개발자 연락처를 입력하고, **Scopes** 단계에서 위 세 범위를 추가합니다.

#### 게시 상태: 테스트 또는 프로덕션

동의 화면에는 게시 상태가 있습니다.

- **테스트(Testing)**: 등록한 **테스트 사용자**만 Google로 로그인할 수 있습니다(최대 100명). 개인 사용이라면 이것으로 충분합니다. 본인 Gmail을 테스트 사용자로 추가하세요.
  - Audience 메뉴 → **Test users**(테스트 사용자) → **Add users**(사용자 추가) → 본인 Gmail 입력 → 저장.
- **프로덕션(In production / Publish app)**: 누구나 로그인합니다. 위 세 범위만 쓰므로 **앱 게시** 버튼을 누르면 됩니다. 검증 제출은 필요 없습니다.

테스트 상태에서 다른 사람이 로그인하면 `access_denied` 또는 "액세스 차단됨" 화면이 나옵니다. 그 경우 테스트 사용자로 추가하거나 게시하세요.

### 9-3. OAuth 클라이언트 ID 만들기

1. 왼쪽 메뉴 **Clients**(클라이언트) → **Create client**(클라이언트 만들기). 예전 화면은 **Credentials → Create credentials → OAuth client ID**입니다.
2. **Application type**(애플리케이션 유형): **Web application**(웹 애플리케이션). 이름은 `CertiHelp web`처럼 적습니다.
3. **Authorized JavaScript origins**(승인된 JavaScript 원본)에 추가합니다.
   - `https://certihelp.vercel.app`
   - `http://localhost:3000` (로컬 개발용)
4. **Authorized redirect URIs**(승인된 리디렉션 URI)에 추가합니다. **이 주소가 정확히 맞아야 합니다.**
   - `https://certihelp.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google` (로컬 개발용)
   - 커스텀 도메인을 쓴다면 그 주소도 추가합니다. 주소는 `BETTER_AUTH_URL`(또는 Vercel 운영 도메인)과 같은 origin이어야 하며, 끝에 `/`를 붙이지 않습니다.
5. **만들기**를 누르면 **Client ID**와 **Client secret**이 나옵니다. 두 값을 안전한 곳에 복사해 둡니다. Client secret은 비밀번호와 같으니 저장소나 문서에 적지 마세요.

### 9-4. Vercel 환경 변수 넣고 다시 배포

1. Vercel 프로젝트 → **Settings → Environment Variables**에 추가합니다.

| 이름 | 값 | 비고 |
|---|---|---|
| `GOOGLE_CLIENT_ID` | 9-3의 Client ID | |
| `GOOGLE_CLIENT_SECRET` | 9-3의 Client secret | Sensitive 옵션을 켭니다 |
| `ADMIN_EMAILS` | 본인 Gmail | 이미 값이 있으면 쉼표로 이어 적습니다. 예: `a@gmail.com,me@gmail.com` |

2. 환경 변수는 **다시 배포해야 반영**됩니다. **Deployments**에서 가장 최근 배포의 `⋯` → **Redeploy**를 누릅니다.
3. 배포가 끝나면 `https://certihelp.vercel.app/sign-in`에 **Google로 계속하기** 버튼이 보이는지 확인합니다.

로컬에서 해 보려면 같은 두 값을 환경 변수로 넘기세요. `BETTER_AUTH_URL`을 비우면 `http://localhost:3000`을 씁니다.

```bash
GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run dev
```

### 9-5. 내 계정을 관리자로 만들기

**방법 A: Google로 로그인하면 자동으로 관리자 (권장)**

1. `ADMIN_EMAILS`에 본인 Gmail을 넣고 재배포합니다(9-4).
2. 배포 주소의 로그인 화면에서 **Google로 계속하기** → 본인 Gmail을 고릅니다. 처음이면 그대로 가입됩니다.
3. 로그인이 끝나면 상단에 **관리 페이지** 메뉴가 보입니다. 보이면 완료입니다.

관리자 권한은 **로그인할 때마다 확인**됩니다. 그래서 `ADMIN_EMAILS`에 추가한 뒤 로그인만 다시 하면 됩니다. 이미 관리자인 계정은 목록에서 빠져도 **강등되지 않습니다**. 권한을 내리려면 `/admin`에서 바꾸세요.

**방법 B: 다른 관리자가 `/admin`에서 올리기**

이미 관리자가 있다면 `/admin` → 사용자 목록 → **역할 변경**으로 본인 계정을 관리자로 바꿀 수 있습니다.

**이메일·비밀번호로 먼저 가입한 계정이 있다면**

- 이메일로 만든 계정은 이메일이 인증되지 않았으므로, `ADMIN_EMAILS`에 있어도 **관리자가 되지 않습니다**(서버 로그에 안내가 남습니다). 이메일 가입은 주소 소유를 확인하지 않기 때문입니다.
- 같은 Gmail로 Google 로그인을 시도하면 "이미 이메일·비밀번호로 가입된 주소입니다"라는 안내가 나옵니다. 이 경우 다음 순서로 합칩니다.
  1. 이메일과 비밀번호로 로그인합니다.
  2. **설정 → 계정 → Google 계정 연결**을 누르고 같은 Gmail로 Google 로그인합니다. 연결 시 Google 계정의 이메일이 이 계정의 이메일과 같아야 합니다.
  3. 연결되면 이 계정은 이메일이 인증된 것으로 기록됩니다. 로그아웃한 뒤 Google로 다시 로그인하면 `ADMIN_EMAILS`에 있는 계정이 관리자가 됩니다.

### 9-6. 문제 해결

| 증상 | 원인과 해결 |
|---|---|
| 버튼이 보이지 않음 | 두 환경 변수 중 하나가 없거나 공백뿐입니다. 둘 다 넣고 Redeploy하세요. |
| Google 화면에 `redirect_uri_mismatch` | 9-3의 Authorized redirect URI가 실제 주소와 다릅니다. `https`, 도메인, 끝의 `/?`를 확인하세요. 변경 뒤 몇 분 걸릴 수 있습니다. |
| "액세스 차단됨" 또는 `access_denied` | 테스트 상태에서 테스트 사용자로 추가되지 않은 계정입니다. Audience에 추가하거나 앱을 게시하세요. |
| "이미 이메일·비밀번호로 가입된 주소입니다" | 9-5의 "이메일·비밀번호로 먼저 가입한 계정이 있다면" 절차로 연결하세요. |
| Google로 로그인했는데 관리 페이지가 없음 | `ADMIN_EMAILS`의 철자와 쉼표를 확인하고, 재배포 뒤 **로그아웃 → Google로 다시 로그인**하세요. 이메일로 가입한 계정이면 9-5를 보세요. |
| 설정에서 "보안을 위해 다시 로그인" | Google로만 가입한 계정은 비밀번호가 없어, 계정 삭제 때 최근 로그인이 필요합니다. 로그아웃 후 Google로 다시 로그인한 뒤 삭제하세요. |

## 10. 시험 일정 자동 동기화 (큐넷)

매일 03:00(한국 시간)에 큐넷 국가기술자격 시험 일정을 공공데이터포털 API에서 가져와 일정 표에 반영합니다. Vercel Cron이 `/api/cron/sync-schedules`를 호출하며, 설정은 `apps/web/vercel.json`에 있습니다. 관리자 화면에서 바로 실행할 수도 있습니다.

### 10-1. 공공데이터포털 서비스 키 받기

1. [공공데이터포털](https://www.data.go.kr)에 로그인하고 **한국산업인력공단_국가자격 시험일정 조회 서비스**(https://www.data.go.kr/data/15074408/openapi.do)에서 활용신청을 합니다. 승인까지 시간이 걸릴 수 있습니다.
2. 마이페이지의 일반 인증키 목록에서 **일반 인증키(Encoding)** 값을 복사합니다. `%2F`, `%3D`처럼 `%`가 들어 있는 값입니다. 이 값은 이미 인코딩되어 있으므로 그대로 붙여넣고, 다시 인코딩하지 마세요.

### 10-2. Vercel 환경 변수

| 이름 | 값 |
|---|---|
| `DATA_GO_KR_SERVICE_KEY` | 10-1의 일반 인증키(Encoding) 값 |
| `CRON_SECRET` | 임의의 긴 문자열. 예: `openssl rand -hex 32`. Vercel Cron은 이 값을 `Authorization: Bearer` 헤더로 보냅니다. |
| `DATA_GO_KR_BASE_URL` | (선택) 기본값 `https://apis.data.go.kr/B490007/qualExamSchd`을 그대로 쓰면 비워 둡니다. |

환경 변수를 넣은 뒤 **Deployments → Redeploy**로 다시 배포하세요. 키와 비밀값은 화면에 다시 표시되지 않으며, 관리자 화면에는 "설정됨/미설정"만 나옵니다.

### 10-3. 실행과 확인

- **관리자 화면**: `/admin?tab=schedules`의 "공식 일정 자동 동기화 (큐넷)" 패널에서 **지금 동기화**를 누르면 추가·변경 건수가 표시됩니다. 패널에는 마지막 실행 시각과 결과가 나옵니다.
- **자동 실행 기록**: Vercel 대시보드의 Cron Jobs에서 호출 결과를 볼 수 있습니다. 실행 결과는 DB의 `sync_runs` 표에도 쌓입니다.
- 같은 내용을 두 번 실행하면 추가·변경이 0건이어야 정상입니다.

### 10-4. 데이터 범위와 한계

- **국가기술자격의 정기 회차(1~9회)만** 반영합니다. 상시 회차(10회 이상), 0회, 국가전문자격(S)·과정평가형(C)·일학습병행(W)은 제외합니다.
- 올해와 내년 일정을 가져옵니다. **2027년 기사 일정은 공고 뒤에 반영**됩니다. 공고 전에는 2027년 기사가 비어 있는 것이 정상입니다.
- **정보처리산업기사**는 현재 공공데이터 목록에 산업기사 항목이 없어 자동으로 채워지지 않습니다. 관리자 화면에서 직접 입력하세요.
- 같은 회차가 **시험 시작일이 서로 다른 두 일정**으로 나오면 어느 쪽이 맞는지 알 수 없으므로 그 회차는 반영하지 않고 로그(`[qnet-sync]`)에 남깁니다. 2026년 기능사 1~4회가 이에 해당합니다. 필요하면 관리자가 직접 입력하세요.
- 같은 회차에 접수 기간이 두 번 나오면 **가장 이른 기간을 기본 접수**로, 나머지는 **추가 접수**로 표시합니다.
- 관리자가 직접 입력한 일정(출처 "수동 입력")은 동기화가 바꾸지 않습니다. 큐넷에서 가져온 일정을 관리자가 고치면 다음 동기화 때 큐넷 값으로 되돌아갑니다.
- 큐넷 목록에서 사라진 일정은 **삭제하지 않고** 그대로 두며, 로그에 남깁니다.
- 공공데이터포털은 하루 호출 한도가 있습니다. 한도를 넘으면 "일일 호출 한도" 오류가 기록되며, 다음 날 다시 실행됩니다.

### 10-5. 문제 해결

| 증상 | 해결 |
|---|---|
| `서비스 키가 등록되지 않았거나 올바르지 않습니다` | 활용신청이 승인되었는지 확인하고, 일반 인증키(**Encoding**) 값을 다시 복사해 넣은 뒤 Redeploy하세요. |
| `DATA_GO_KR_SERVICE_KEY 환경 변수가 설정되지 않았습니다` | 10-2의 환경 변수를 넣고 Redeploy하세요. |
| Cron 호출이 401 | `CRON_SECRET`이 없거나 Vercel의 값과 다릅니다. 값을 확인하고 Redeploy하세요. 관리자 화면의 "지금 동기화"는 CRON_SECRET과 관계없이 동작합니다. |
| `큐넷 API 연결 실패` 또는 시간 초과 | 일시적인 문제일 수 있습니다. 호출마다 3회까지 자동 재시도하므로 잠시 뒤 "지금 동기화"를 다시 누르세요. 기존 일정은 실패해도 바뀌지 않습니다. |
