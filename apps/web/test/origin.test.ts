import { describe, expect, it } from 'vitest';
import { canonicalDecision, publicOriginFrom, trustedOriginsFrom } from '../lib/origin';
import { authErrorMessage } from '../lib/auth-messages';

const PROD = { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'certihelp.vercel.app' };

describe('publicOriginFrom', () => {
  it('prefers BETTER_AUTH_URL (trailing slashes removed)', () => {
    expect(publicOriginFrom({ BETTER_AUTH_URL: 'https://x.example.com//' })).toBe('https://x.example.com');
  });
  it('uses the Vercel production host over localhost', () => {
    expect(publicOriginFrom(PROD)).toBe('https://certihelp.vercel.app');
    expect(publicOriginFrom({ VERCEL_PROJECT_PRODUCTION_URL: 'https://certihelp.vercel.app/' })).toBe(
      'https://certihelp.vercel.app',
    );
  });
  it('falls back to localhost outside Vercel and throws on Vercel without any setting', () => {
    expect(publicOriginFrom({})).toBe('http://localhost:3000');
    expect(() => publicOriginFrom({ VERCEL: '1' })).toThrow('BETTER_AUTH_URL is not set');
  });
});

describe('trustedOriginsFrom', () => {
  it('always contains the public origin only when no Vercel host is set', () => {
    expect(trustedOriginsFrom(PROD)).toEqual(['https://certihelp.vercel.app']);
  });
  it('adds VERCEL_URL and VERCEL_BRANCH_URL with an https prefix', () => {
    expect(
      trustedOriginsFrom({
        ...PROD,
        VERCEL_URL: 'certihelp-abc123-lee-sumins-projects.vercel.app',
        VERCEL_BRANCH_URL: 'certihelp-git-main-lee-sumins-projects.vercel.app',
      }),
    ).toEqual([
      'https://certihelp.vercel.app',
      'https://certihelp-abc123-lee-sumins-projects.vercel.app',
      'https://certihelp-git-main-lee-sumins-projects.vercel.app',
    ]);
  });
  it('does not duplicate entries and ignores blank values', () => {
    expect(
      trustedOriginsFrom({ ...PROD, VERCEL_URL: 'certihelp.vercel.app', VERCEL_BRANCH_URL: '  ' }),
    ).toEqual(['https://certihelp.vercel.app']);
  });
  it('keeps an explicit BETTER_AUTH_URL as the first origin', () => {
    expect(trustedOriginsFrom({ BETTER_AUTH_URL: 'http://localhost:3100', VERCEL_URL: 'a.vercel.app' })).toEqual([
      'http://localhost:3100',
      'https://a.vercel.app',
    ]);
  });
});

describe('canonicalDecision', () => {
  const base = { vercelEnv: 'production', canonicalOrigin: 'https://certihelp.vercel.app' };

  it('redirects a GET on another host to the canonical origin, keeping path and query', () => {
    expect(
      canonicalDecision({ ...base, host: 'certihelp-git-main-lee-sumins-projects.vercel.app', method: 'GET', path: '/exams/3?mode=practice' }),
    ).toEqual({ kind: 'redirect', location: 'https://certihelp.vercel.app/exams/3?mode=practice' });
  });
  it('redirects a HEAD on another host too', () => {
    expect(canonicalDecision({ ...base, host: 'other.vercel.app', method: 'HEAD', path: '/' })).toEqual({
      kind: 'redirect',
      location: 'https://certihelp.vercel.app/',
    });
  });
  it('passes the canonical host (case-insensitive)', () => {
    expect(canonicalDecision({ ...base, host: 'CertiHelp.vercel.app', method: 'GET', path: '/' })).toEqual({ kind: 'pass' });
  });
  it('answers 421 for a non-GET API request on another host', () => {
    expect(canonicalDecision({ ...base, host: 'other.vercel.app', method: 'POST', path: '/api/auth/sign-up/email' })).toEqual({
      kind: 'misdirected',
    });
    expect(canonicalDecision({ ...base, host: 'other.vercel.app', method: 'DELETE', path: '/api/exams/1' })).toEqual({
      kind: 'misdirected',
    });
  });
  it('does not redirect outside production (preview, unset, local)', () => {
    for (const vercelEnv of ['preview', undefined, 'development']) {
      expect(canonicalDecision({ ...base, vercelEnv, host: 'other.vercel.app', method: 'GET', path: '/' })).toEqual({
        kind: 'pass',
      });
    }
  });
});

describe('authErrorMessage', () => {
  it('maps INVALID_ORIGIN to the Korean message naming the canonical origin', () => {
    expect(authErrorMessage({ code: 'INVALID_ORIGIN', message: 'Invalid origin' }, 'https://certihelp.vercel.app')).toBe(
      '이 주소에서는 로그인할 수 없습니다. https://certihelp.vercel.app 에서 다시 시도하세요.',
    );
  });
  it('keeps the existing code messages and falls back to the server message, then the generic text', () => {
    expect(authErrorMessage({ code: 'USER_ALREADY_EXISTS' }, 'x')).toBe('이미 가입된 이메일입니다. 로그인해 주세요.');
    expect(authErrorMessage({ code: 'SOMETHING_ELSE', message: 'raw' }, 'x')).toBe('raw');
    expect(authErrorMessage({}, 'x')).toBe('요청을 처리하지 못했습니다. 다시 시도하세요.');
    expect(authErrorMessage(undefined, 'x')).toBe('요청을 처리하지 못했습니다. 다시 시도하세요.');
  });
});
