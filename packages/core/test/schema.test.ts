import { describe, it, expect } from 'vitest';
import { validateQuestion } from '../src/index';

const mc = (over: Record<string, unknown> = {}) => ({
  subject: '데이터베이스 구축',
  type: 'multiple_choice',
  question: '다음 중 제3정규형(3NF)의 조건으로 옳은 것은?',
  choices: ['원자값', '부분 함수 종속 제거', '이행 함수 종속 제거', '다치 종속 제거'],
  answer: 2,
  explanation: '이행적 함수 종속을 제거한 상태가 3NF이다.',
  difficulty: 'medium',
  source_ref: '자료 p.42',
  ...over,
});

describe('TC-CORE-03 valid questions', () => {
  it('accepts a valid multiple_choice question and normalizes source_ref', () => {
    const r = validateQuestion(mc());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.type).toBe('multiple_choice');
      expect(r.value.answer).toBe(2);
      expect(r.value.sourceRef).toBe('자료 p.42');
      expect(r.value.choices).toHaveLength(4);
    }
  });

  it('accepts a valid short_answer question and stores choices as []', () => {
    const r = validateQuestion({
      subject: '데이터 모델링',
      type: 'short_answer',
      question: '정규화의 목적을 쓰시오.',
      answer: '이상 현상 제거',
      choices: ['무시됨'],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.choices).toEqual([]);
      expect(r.value.answer).toBe('이상 현상 제거');
      expect(r.value.explanation).toBe('');
      expect(r.value.difficulty).toBe('medium');
    }
  });
});

describe('TC-CORE-04 invalid questions are rejected', () => {
  it('rejects a multiple_choice with only 1 choice', () => {
    const r = validateQuestion(mc({ choices: ['only'], answer: 0 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/choices/);
  });

  it('rejects answer out of range with a readable message', () => {
    const r = validateQuestion(mc({ answer: 7 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('answer: 정답 번호(7)가 보기 범위(0-3)를 벗어났습니다');
  });

  it('rejects an empty question', () => {
    const r = validateQuestion(mc({ question: '   ' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/question/);
  });

  it('rejects an invalid type', () => {
    const r = validateQuestion(mc({ type: 'essay' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/type/);
  });

  it('rejects a non-object input', () => {
    expect(validateQuestion('nope').ok).toBe(false);
  });
});

describe('TC-CORE-04 rejection reasons are Korean and name the field', () => {
  // Every case must be Hangul-only in its wording: no zod default English leaks through.
  const ENGLISH_LEAK = /\b(must|expected|Invalid|received|too_small|too_big|is required|invalid)\b/i;

  const cases: [string, Record<string, unknown> | string, RegExp][] = [
    ['choices count', { choices: ['only'], answer: 0 }, /^choices: 객관식 보기는 2~6개여야 합니다 \(현재 1개\)$/],
    ['too many choices', { choices: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], answer: 0 }, /^choices: 객관식 보기는 2~6개여야 합니다 \(현재 7개\)$/],
    ['empty choice', { choices: ['a', '  ', 'c'], answer: 0 }, /^choices\[1\]: 보기 내용이 비어 있습니다$/],
    ['answer out of range', { answer: 7 }, /^answer: 정답 번호\(7\)가 보기 범위\(0-3\)를 벗어났습니다$/],
    ['answer not an index', { answer: 'abc' }, /^answer: 객관식 정답은 보기 번호/],
    ['missing answer', { answer: undefined }, /^answer: 정답\(answer\)이 없습니다$/],
    ['empty question', { question: '   ' }, /^question: 문제 내용이 비어 있습니다$/],
    ['missing question', { question: undefined }, /^question: 필수 항목입니다$/],
    ['invalid type', { type: 'essay' }, /^type: multiple_choice 또는 short_answer여야 합니다$/],
    ['invalid difficulty', { difficulty: 'extreme' }, /^difficulty: easy, medium, hard 중 하나여야 합니다$/],
    ['wrong explanation type', { explanation: 42 }, /^explanation: 문자열 형식이어야 합니다$/],
    ['missing subject', { subject: undefined }, /^subject: 필수 항목입니다$/],
    ['empty subject', { subject: ' ' }, /^subject: 과목이 비어 있습니다$/],
    ['not an object', 'nope', /^문제 항목: 객체 형식이어야 합니다$/],
  ];

  it.each(cases)('%s', (_name, over, expected) => {
    const raw = typeof over === 'string' ? over : mc(over);
    const r = validateQuestion(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(expected);
      expect(r.error).not.toMatch(ENGLISH_LEAK);
    }
  });

  it('short_answer with an empty answer explains the requirement in Korean', () => {
    const r = validateQuestion({ subject: '과목', type: 'short_answer', question: '문제', answer: '  ' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('answer: 주관식 정답은 비어 있지 않은 문자열이어야 합니다');
  });
});
