import { describe, expect, it } from 'vitest';
import {
  emailDomain,
  normalizeDomain,
  parseDomains,
  parseMetadata,
  samlEndpoints,
  ssoProviderIdOf,
} from './sso';

/** Company sign-in's shared rules (00639): domains, metadata, the provider of a session. */

describe('domains', () => {
  it('reads a domain the way people type it', () => {
    expect(normalizeDomain(' @Sirket.COM. ')).toBe('sirket.com');
    expect(normalizeDomain('sirket.com.tr')).toBe('sirket.com.tr');
    for (const bad of ['sirket', 'http://sirket.com', 'a b.com', '-x.com', '']) {
      expect(normalizeDomain(bad), bad).toBeNull();
    }
  });

  it('splits a box of domains, each once, and refuses public mail domains', () => {
    expect(parseDomains('sirket.com, Sirket.com\nsirket.com.tr')).toEqual({
      ok: true,
      domains: ['sirket.com', 'sirket.com.tr'],
    });
    expect(parseDomains('  ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDomains('sirket.com, nope')).toEqual({
      ok: false,
      reason: 'invalid',
      domain: 'nope',
    });
    expect(parseDomains('sirket.com gmail.com')).toEqual({
      ok: false,
      reason: 'public',
      domain: 'gmail.com',
    });
    const many = Array.from({ length: 21 }, (_, i) => `s${i}.com`).join(',');
    expect(parseDomains(many)).toEqual({ ok: false, reason: 'too_many' });
  });

  it('takes the domain of an e-mail address', () => {
    expect(emailDomain('Ayse.Kaya@Sirket.com')).toBe('sirket.com');
    expect(emailDomain('no-at-sign')).toBeNull();
    expect(emailDomain('@sirket.com')).toBeNull();
  });
});

describe('ssoProviderIdOf', () => {
  it('names the SSO provider only for an SSO sign-in', () => {
    const id = '3f6c7e3a-1b2c-4d5e-8f90-123456789abc';
    expect(ssoProviderIdOf({ app_metadata: { provider: `sso:${id.toUpperCase()}` } })).toBe(id);
    expect(ssoProviderIdOf({ app_metadata: { provider: 'google' } })).toBeNull();
    expect(ssoProviderIdOf({ app_metadata: { provider: 'sso:not-a-uuid' } })).toBeNull();
    expect(ssoProviderIdOf(null)).toBeNull();
  });
});

describe('metadata and endpoints', () => {
  it('takes an https metadata URL or the XML, nothing else', () => {
    expect(parseMetadata(' https://x.okta.com/app/1/sso/saml/metadata ')).toEqual({
      ok: true,
      metadataUrl: 'https://x.okta.com/app/1/sso/saml/metadata',
    });
    expect(parseMetadata('<md:EntityDescriptor entityID="x"/>')).toEqual({
      ok: true,
      metadataXml: '<md:EntityDescriptor entityID="x"/>',
    });
    for (const bad of ['', 'http://x.okta.com/metadata', '<html></html>', 'okta']) {
      expect(parseMetadata(bad).ok, bad).toBe(false);
    }
  });

  it('gives the ACS URL and Entity ID under the project auth URL', () => {
    expect(samlEndpoints('https://abc.supabase.co/')).toEqual({
      acsUrl: 'https://abc.supabase.co/auth/v1/sso/saml/acs',
      entityId: 'https://abc.supabase.co/auth/v1/sso/saml/metadata',
    });
  });
});
