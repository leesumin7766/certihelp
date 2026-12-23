import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq } from './helpers';
import { seoulDay } from './dash-helpers';

// 정보처리기사 subjects as the catalog seeds them (certification pass rule: 과목 평균 60점, 과목당 40점).
const SUBJECTS = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];
const CHOICES = ['가', '나', '다', '라'];
// Two questions per subject, all with the correct answer at index 0.
const QUESTIONS = SUBJECTS.flatMap((subject) => [1, 2].map((n) => ({ subject, text: `${subject} 문제 ${n}`, answer: 0 })));

test.describe('TC-PASS-01 과락 (정보처리기사 학습 공간)', () => {
  test('평균 80점이어도 데이터베이스 구축 0점이면 불합격 (과락), 과목별 점수표에 표시', async ({ page }) => {
    // The linked study space comes from the certification page, the way a learner makes it.
    await page.goto('/certs/info-processing-engineer#prepare');
    const form = page.getByRole('form', { name: '목표 시험 등록' });
    await form.getByLabel(/직접 목표 날짜 정하기|회차가 없거나/).check();
    await form.locator('input[name="targetDate"]').fill(seoulDay(60));
    await form.getByRole('button', { name: '목표 시험 등록하기' }).click();
    await expect(page.getByRole('status').filter({ hasText: '목표 시험이 등록되었습니다' })).toBeVisible();
    const examHref = (await page.getByRole('link', { name: '학습 공간 열기' }).getAttribute('href'))!;
    const examId = Number(examHref.split('/').pop());
    expect(examId).toBeGreaterThan(0);

    // Ten questions: 2 per subject. The study space was prefilled with the certification's subjects.
    const saved = await (
      await page.request.post(`/api/exams/${examId}/questions`, {
        data: QUESTIONS.map((q) => mcq(q.subject, q.text, CHOICES, q.answer)),
      })
    ).json();
    expect(saved.saved).toBe(10);

    // Mock exam: every answer right except both 데이터베이스 구축 questions (choice 1 is wrong).
    await page.goto(`/exams/${examId}/solve?mode=mock`);
    for (let pos = 1; pos <= 10; pos++) {
      await page.getByTestId(`q-nav-${pos}`).click();
      const text = ((await page.getByTestId('question-text').textContent()) ?? '').trim();
      const q = QUESTIONS.find((x) => x.text === text)!;
      await page.getByTestId(`choice-${q.subject === '데이터베이스 구축' ? 1 : q.answer}`).click();
    }
    await page.getByTestId('submit-exam').click();
    await page.getByTestId('confirm-submit').click();

    await expect(page).toHaveURL(/\/attempts\/\d+$/);
    await expect(page.getByTestId('score')).toHaveText('80');
    await expect(page.getByTestId('pass-badge')).toHaveText('불합격 (과락)');
    await expect(page.getByTestId('rule-text')).toHaveText('합격 기준: 과목 평균 60점 이상, 과목당 40점 이상');
    await expect(page.getByTestId('fail-reason')).toHaveText('평균 80점이지만 데이터베이스 구축 과목이 40점 미만입니다.');

    const rows = page.getByTestId('subject-row');
    await expect(rows).toHaveCount(5);
    const dbRow = rows.filter({ hasText: '데이터베이스 구축' });
    await expect(dbRow).toHaveAttribute('data-status', 'fail');
    await expect(dbRow).toContainText('0 / 2');
    await expect(dbRow).toContainText('0점');
    await expect(dbRow).toContainText('과락');
    await expect(rows.filter({ hasText: '소프트웨어 설계' })).toHaveAttribute('data-status', 'pass');
    await expect(rows.filter({ hasText: '소프트웨어 설계' })).toContainText('통과');
  });
});

test.describe('TC-PASS-02 plain pass score (unlinked study space)', () => {
  test('60% against a pass score of 60 passes, with no subject table', async ({ page, request }) => {
    const exam = await createExam(request, { passScore: 60 });
    await importQuestions(
      request,
      exam.id,
      [1, 2, 3, 4, 5].map((n) => mcq('데이터베이스', `평문 ${n}`, CHOICES, 0)),
    );
    const started = await (await request.post('/api/attempts', { data: { examId: exam.id, mode: 'mock' } })).json();
    for (const [i, q] of started.questions.entries()) {
      await request.post(`/api/attempts/${started.attemptId}/answers`, { data: { questionId: q.id, selected: i < 3 ? 0 : 1 } });
    }
    await request.post(`/api/attempts/${started.attemptId}/finish`);

    await page.goto(`/attempts/${started.attemptId}`);
    await expect(page.getByTestId('score')).toHaveText('60');
    await expect(page.getByTestId('pass-badge')).toHaveText('합격');
    await expect(page.getByTestId('rule-text')).toHaveText('합격 기준: 60점 이상');
    await expect(page.getByTestId('subject-table')).toHaveCount(0);
  });
});
