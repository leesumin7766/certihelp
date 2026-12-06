import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/** Unique display name so tests never see each other's data (the database is shared within a run). */
export function uniq(label: string): string {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface ExamRef {
  id: number;
  name: string;
}

export async function createExam(
  request: APIRequestContext,
  body: { name?: string; subjects?: string[]; timeLimitMin?: number; passScore?: number } = {},
): Promise<ExamRef> {
  const res = await request.post('/api/exams', {
    data: { name: uniq('시험'), subjects: [], timeLimitMin: 60, passScore: 60, ...body },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { exam } = await res.json();
  return { id: exam.id, name: exam.name };
}

export async function importQuestions(request: APIRequestContext, examId: number, questions: unknown[]) {
  const res = await request.post(`/api/exams/${examId}/questions`, { data: questions });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { saved: number; rejected: { index: number; error: string }[] };
}

export function mcq(subject: string, question: string, choices: string[], answer: number, explanation = '') {
  return { subject, type: 'multiple_choice', question, choices, answer, explanation, difficulty: 'medium' };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds a choice button by its text (choice indexes are not stable across attempts). */
export function choiceByText(page: Page, text: string): Locator {
  return page.locator('[data-testid^="choice-"]').filter({ hasText: new RegExp(`^\\d+\\s*${escapeRegExp(text)}$`) });
}
