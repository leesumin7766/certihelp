import { expect, test } from '@playwright/test';
import { importQuestions, mcq, uniq } from './helpers';
import { seoulToday } from './dash-helpers';

const SUBJECTS = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];

test.describe('TC-PROG-01 progress does not claim 100% after a few questions', () => {
  test('10 answered questions of a 정보처리기사 goal read "10 / 300", not 100%', async ({ page, request }) => {
    // A goal dated today: the nearest goal, so the today strip's ring is this one.
    const goalRes = await request.post('/api/goals', {
      data: { certSlug: 'info-processing-engineer', targetDate: seoulToday(), createStudySpace: true },
    });
    expect(goalRes.status(), await goalRes.text()).toBe(201);
    const { examId } = (await goalRes.json()) as { examId: number };

    const subjectTag = uniq('진행');
    await importQuestions(
      request,
      examId,
      Array.from({ length: 10 }, (_, i) => mcq(SUBJECTS[i % SUBJECTS.length], `${subjectTag} 문제 ${i + 1}`, ['가', '나', '다', '라'], 0)),
    );

    // Answer all ten in practice (the answers go through the attempt API, as the practice screen sends them).
    const started = await (await request.post('/api/attempts', { data: { examId, mode: 'practice', count: 10 } })).json();
    for (const q of started.questions) {
      const res = await request.post(`/api/attempts/${started.attemptId}/answers`, { data: { questionId: q.id, selected: 0 } });
      expect(res.ok()).toBeTruthy();
    }

    await page.goto('/');
    const ring = page.getByTestId('strip-goal-progress');
    await expect(ring).toHaveText('푼 문제 10 / 목표 300');
    await expect(page.getByRole('img', { name: '문제 풀이 진행률 3%' })).toBeVisible();
    await expect(ring).not.toContainText('100%');
    // The bank has 10 questions against a target of 300: the hint to add more links to the study space.
    await expect(page.getByTestId('strip-goal').getByRole('link', { name: '문제를 더 추가하면 실전처럼 연습할 수 있어요' })).toHaveAttribute('href', `/exams/${examId}`);

    const card = page.getByTestId('goal-card').filter({ has: page.locator(`a[href="/exams/${examId}"]`) }).first();
    await expect(card.getByTestId('goal-progress')).toHaveText('푼 문제 10 / 목표 300');

    await page.goto('/study');
    const study = page.locator('article').filter({ has: page.locator(`a[href="/exams/${examId}"]`) }).first();
    await expect(study.getByTestId('study-progress')).toHaveText('푼 문제 10 / 목표 300');
  });
});
