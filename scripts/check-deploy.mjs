#!/usr/bin/env node
// Post-deploy check for CertiHelp's remote MCP endpoint (claude.ai / ChatGPT connectors).
//
// Usage:  node scripts/check-deploy.mjs https://<domain>
//
// Prints one PASS or FAIL line per check and exits with 1 if any check failed. No dependencies (Node 20+).
// It only reads public endpoints: it never signs in and never sends credentials.

const RAW_BASE = process.argv[2];
if (!RAW_BASE) {
  console.error('사용법: node scripts/check-deploy.mjs https://<배포 주소>');
  process.exit(2);
}

let base;
try {
  const url = new URL(RAW_BASE);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocol');
  base = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
} catch {
  console.error(`잘못된 주소입니다: ${RAW_BASE}`);
  process.exit(2);
}

const MCP_RESOURCE = `${base}/api/mcp`;
const AUTH_ISSUER = `${base}/api/auth`;
const TIMEOUT_MS = 15_000;
const results = [];

function report(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function call(path, init = {}) {
  return fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
}

async function json(res) {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

async function check(name, fn) {
  try {
    const detail = await fn();
    report(name, true, detail);
  } catch (err) {
    report(name, false, err instanceof Error ? err.message : String(err));
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

console.log(`배포 점검: ${base}\n`);

// 1. The app answers. Signed-out visitors are redirected to the sign-in page.
await check('웹 앱 응답 (GET /)', async () => {
  const res = await call('/');
  expect(res.status < 500, `HTTP ${res.status}`);
  expect(res.status === 200 || (res.status >= 300 && res.status < 400), `HTTP ${res.status}`);
  return `HTTP ${res.status}${res.headers.get('location') ? ` → ${res.headers.get('location')}` : ''}`;
});

// 2. The MCP endpoint rejects anonymous calls with a challenge that points at the resource metadata.
let resourceMetadataUrl = `${base}/.well-known/oauth-protected-resource`;
await check('MCP 무인증 호출 → 401 + resource_metadata', async () => {
  const res = await call('/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  expect(res.status === 401, `HTTP ${res.status} (401 기대)`);
  const challenge = res.headers.get('www-authenticate') ?? '';
  expect(challenge.includes('Bearer'), `WWW-Authenticate에 Bearer 없음: "${challenge}"`);
  const match = /resource_metadata="([^"]+)"/.exec(challenge);
  expect(match, `WWW-Authenticate에 resource_metadata 없음: "${challenge}"`);
  resourceMetadataUrl = match[1];
  return resourceMetadataUrl;
});

// 3. Protected resource metadata (RFC 9728): the resource is the MCP URL and the issuer is this app's auth API.
await check('보호 리소스 메타데이터 (resource, authorization_servers)', async () => {
  const res = await fetch(resourceMetadataUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  expect(res.ok, `HTTP ${res.status}`);
  const meta = await json(res);
  expect(meta?.resource === MCP_RESOURCE, `resource = ${meta?.resource} (기대: ${MCP_RESOURCE})`);
  expect(
    Array.isArray(meta.authorization_servers) && meta.authorization_servers.length > 0,
    'authorization_servers가 비어 있음',
  );
  expect(meta.authorization_servers.includes(AUTH_ISSUER), `authorization_servers에 ${AUTH_ISSUER} 없음`);
  return meta.resource;
});

// 4. Authorization server metadata (RFC 8414, path-inserted form for an issuer with a path).
await check('인증 서버 메타데이터 (엔드포인트, S256)', async () => {
  const res = await fetch(`${base}/.well-known/oauth-authorization-server/api/auth`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  expect(res.ok, `HTTP ${res.status}`);
  const meta = await json(res);
  expect(meta?.issuer === AUTH_ISSUER, `issuer = ${meta?.issuer} (기대: ${AUTH_ISSUER})`);
  for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) {
    expect(typeof meta[key] === 'string' && meta[key].startsWith(base), `${key} 없음 또는 주소 불일치`);
  }
  expect(
    Array.isArray(meta.code_challenge_methods_supported) && meta.code_challenge_methods_supported.includes('S256'),
    'code_challenge_methods_supported에 S256 없음',
  );
  return 'authorization/token/registration, S256';
});

// 5. Signing keys for access tokens.
await check('JWKS 공개 키 (/api/auth/jwks)', async () => {
  const res = await fetch(`${AUTH_ISSUER}/jwks`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  expect(res.ok, `HTTP ${res.status}`);
  const body = await json(res);
  expect(Array.isArray(body?.keys) && body.keys.length > 0, 'keys가 비어 있음');
  return `${body.keys.length}개`;
});

// 6. Browser-based clients (MCP Inspector) call dynamic registration cross-origin, so the preflight must allow it.
await check('CORS 프리플라이트 (클라이언트 등록 엔드포인트)', async () => {
  const res = await call('/api/auth/oauth2/register', {
    method: 'OPTIONS',
    headers: {
      origin: 'https://inspector.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  });
  expect(res.status >= 200 && res.status < 300, `HTTP ${res.status}`);
  expect(res.headers.get('access-control-allow-origin'), 'Access-Control-Allow-Origin 없음');
  expect(
    (res.headers.get('access-control-allow-methods') ?? '').includes('POST'),
    'Access-Control-Allow-Methods에 POST 없음',
  );
  return `HTTP ${res.status}`;
});

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} 통과${failed ? `, ${failed}개 실패` : ''}`);
process.exit(failed ? 1 : 0);
