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
    if (!r.ok) expect(r.error).toContain('answer 7 is out of range (0-3)');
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
