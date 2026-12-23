import { describe, it, expect } from 'vitest';
import { registrationStatus } from '../src/index';

const TODAY = '2026-12-20';

describe('TC-CORE-20 registration status (fixed today)', () => {
  const exam = { examStart: '2027-01-20', examEnd: null };
  it('open when today is inside the registration window (both ends included)', () => {
    expect(registrationStatus({ regStart: '2026-12-20', regEnd: '2027-01-05', ...exam }, TODAY)).toBe('open');
    expect(registrationStatus({ regStart: '2026-12-01', regEnd: '2026-12-20', ...exam }, TODAY)).toBe('open');
  });
  it('upcoming before reg_start, closed after reg_end', () => {
    expect(registrationStatus({ regStart: '2026-12-21', regEnd: '2027-01-05', ...exam }, TODAY)).toBe('upcoming');
    expect(registrationStatus({ regStart: '2026-11-01', regEnd: '2026-12-19', ...exam }, TODAY)).toBe('closed');
  });
  it('ended once the last exam day has passed, whatever the registration dates', () => {
    expect(registrationStatus({ regStart: '2026-10-01', regEnd: '2026-11-01', examStart: '2026-12-01', examEnd: '2026-12-19' }, TODAY)).toBe('ended');
    expect(registrationStatus({ regStart: null, regEnd: null, examStart: '2026-12-19', examEnd: null }, TODAY)).toBe('ended');
    // the exam day itself is not over yet
    expect(registrationStatus({ regStart: null, regEnd: null, examStart: TODAY, examEnd: null }, TODAY)).toBe('unknown');
  });
  it('unknown when registration dates are not published', () => {
    expect(registrationStatus({ regStart: null, regEnd: null, ...exam }, TODAY)).toBe('unknown');
  });
});
