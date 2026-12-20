import { describe, it, expect } from 'vitest';
import { ACCOUNT_LINKING_OPTIONS, adminRoleForNewUser, socialProvidersFor } from '../lib/auth-options';

describe('TC-GOOGLE-04 account linking options (no implicit merge)', () => {
  it('implicit linking is disabled, explicit linking stays on with the same email rule', () => {
    expect(ACCOUNT_LINKING_OPTIONS).toEqual({ enabled: true, disableImplicitLinking: true, allowDifferentEmails: false });
  });
});

describe('TC-GOOGLE-03 social providers follow the Google configuration', () => {
  it('no Google config → no providers (no button, no provider registered)', () => {
    expect(socialProvidersFor(null)).toEqual({});
  });

  it('Google config → one google provider with the client, and exactly openid email profile', () => {
    const providers = socialProvidersFor({ clientId: 'cid', clientSecret: 'csecret' });
    expect(Object.keys(providers)).toEqual(['google']);
    expect(providers.google).toMatchObject({
      clientId: 'cid',
      clientSecret: 'csecret',
      disableDefaultScope: true,
      scope: ['openid', 'email', 'profile'],
    });
  });
});

describe('TC-ADMIN-09 role for a new account (ADMIN_EMAILS needs a verified email)', () => {
  const listed = ['owner@gmail.com'];

  it('listed and verified (Google sign-up) → admin', () => {
    expect(adminRoleForNewUser({ email: 'owner@gmail.com', emailVerified: true }, listed)).toBe('admin');
  });

  it('listed but unverified (email/password sign-up) → no role change', () => {
    expect(adminRoleForNewUser({ email: 'owner@gmail.com', emailVerified: false }, listed)).toBeNull();
  });

  it('verified but not listed → no role change', () => {
    expect(adminRoleForNewUser({ email: 'other@gmail.com', emailVerified: true }, listed)).toBeNull();
  });

  it('matches the list case-insensitively, trimmed', () => {
    expect(adminRoleForNewUser({ email: ' OWNER@Gmail.com ', emailVerified: true }, [' owner@gmail.COM'])).toBe('admin');
    expect(adminRoleForNewUser({ email: 'owner@gmail.com', emailVerified: true }, [])).toBeNull();
  });
});
