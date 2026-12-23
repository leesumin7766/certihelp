import { expect, test } from '@playwright/test';
import { E2E_BASE_URL, E2E_USER } from './paths';
import { uniq } from './helpers';

// A state-changing auth request whose Origin is not trusted is refused (Better Auth's CSRF check) with INVALID_ORIGIN.
// The UI message for that code is unit-tested (test/origin.test.ts); here the API answer is checked.
// The request carries the signed-in cookies, because Better Auth checks Origin only when a cookie is present.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.0.2.6' } });

test.describe('TC-AUTH-06', () => {
  test('sign-up and sign-in with a foreign Origin are refused with 403 INVALID_ORIGIN', async ({ request }) => {
    const email = `${uniq('auth06').replace(/\s+/g, '')}@certihelp.test`;
    const foreign = await request.post('/api/auth/sign-up/email', {
      headers: { origin: 'http://evil.example' },
      data: { email, password: 'password-606', name: '외부 출처' },
    });
    expect(foreign.status()).toBe(403);
    expect((await foreign.json()).code).toBe('INVALID_ORIGIN');

    const signIn = await request.post('/api/auth/sign-in/email', {
      headers: { origin: 'http://evil.example' },
      data: { email: E2E_USER.email, password: E2E_USER.password },
    });
    expect(signIn.status()).toBe(403);
    expect((await signIn.json()).code).toBe('INVALID_ORIGIN');

    // Control: the same request with the app's own origin is not refused by the origin check.
    const own = await request.post('/api/auth/sign-in/email', {
      headers: { origin: E2E_BASE_URL },
      data: { email: E2E_USER.email, password: E2E_USER.password },
    });
    expect(own.status()).toBe(200);
  });
});
