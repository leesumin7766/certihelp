import { expect, test } from '@playwright/test';

// No session at all: API routes answer 401 with a Korean message instead of redirecting.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('TC-AUTH-03', () => {
  test('API routes return 401 JSON without a session', async ({ request }) => {
    const create = await request.post('/api/exams', { data: { name: '무인증' } });
    expect(create.status()).toBe(401);
    expect(await create.json()).toEqual({ error: '로그인이 필요합니다.' });

    const list = await request.get('/api/attempts/1');
    expect(list.status()).toBe(401);
    expect((await list.json()).error).toBe('로그인이 필요합니다.');

    const answer = await request.post('/api/attempts/1/answers', { data: { questionId: 1, selected: 0 } });
    expect(answer.status()).toBe(401);
  });
});
