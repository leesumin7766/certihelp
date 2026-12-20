import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { googleOAuthConfig, googleErrorMessage, isGoogleConfigured, GOOGLE_SCOPES } from '../lib/google';
import { GoogleSignInSection } from '../app/google-sign-in';

describe('TC-GOOGLE-03 Google is enabled only with both env values', () => {
  it('no env → no config, no button', () => {
    expect(googleOAuthConfig({})).toBeNull();
    expect(isGoogleConfigured({})).toBe(false);
    const html = renderToStaticMarkup(
      createElement(GoogleSignInSection, { enabled: isGoogleConfigured({}), callbackURL: '/', errorCallbackURL: '/sign-in' }),
    );
    expect(html).toBe('');
  });

  it('only one of the two values → still disabled', () => {
    expect(googleOAuthConfig({ GOOGLE_CLIENT_ID: 'id-only' })).toBeNull();
    expect(googleOAuthConfig({ GOOGLE_CLIENT_SECRET: 'secret-only' })).toBeNull();
    expect(googleOAuthConfig({ GOOGLE_CLIENT_ID: '  ', GOOGLE_CLIENT_SECRET: 'x' })).toBeNull();
  });

  it('both values → config with trimmed values; the section shows the button and the divider', () => {
    expect(googleOAuthConfig({ GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: ' secret ' })).toEqual({
      clientId: 'id',
      clientSecret: 'secret',
    });
    expect(GOOGLE_SCOPES).toEqual(['openid', 'email', 'profile']);
    const html = renderToStaticMarkup(
      createElement(GoogleSignInSection, { enabled: true, callbackURL: '/', errorCallbackURL: '/sign-in' }),
    );
    expect(html).toContain('Google로 계속하기');
    expect(html).toContain('또는');
  });

  it('maps known Google error codes to Korean text, and unknown codes to a generic line', () => {
    expect(googleErrorMessage('account_not_linked')).toBe(
      '이미 이메일·비밀번호로 가입된 주소입니다. 이메일로 로그인한 뒤 설정에서 Google 계정을 연결하세요.',
    );
    expect(googleErrorMessage(null)).toBeNull();
    expect(googleErrorMessage('something_else')).toBe('Google 로그인에 실패했습니다. 다시 시도하세요.');
  });
});
