import { describe, expect, it } from 'vitest';
import { ilikeExact, parseGroupFilter, parseUserFilter } from './filter';

describe('parseUserFilter', () => {
  it('reads what Okta and Microsoft Entra ID send', () => {
    expect(parseUserFilter('userName eq "ada@acme.example"')).toEqual({
      attribute: 'userName',
      value: 'ada@acme.example',
    });
    expect(parseUserFilter('externalId eq "00u1"')).toEqual({
      attribute: 'externalId',
      value: '00u1',
    });
    expect(parseUserFilter('emails[type eq "work"].value eq "Ada@Acme.example"')).toEqual({
      attribute: 'email',
      value: 'ada@acme.example',
    });
    expect(parseUserFilter('USERNAME EQ "a\\"b"')).toEqual({ attribute: 'userName', value: 'a"b' });
  });

  it('takes no filter as none, and refuses what it can’t answer', () => {
    expect(parseUserFilter(null)).toBeNull();
    expect(parseUserFilter(' ')).toBeNull();
    for (const raw of [
      'userName co "ada"',
      'userName eq "a" or userName eq "b"',
      'active eq true',
      'userName eq ""',
    ]) {
      expect(parseUserFilter(raw)).toBe('invalid');
    }
  });

  it('matches a userName only as itself', () => {
    expect(ilikeExact('a_b%c\\d')).toBe('a\\_b\\%c\\\\d');
  });
});

describe('parseGroupFilter', () => {
  it('reads displayName and externalId, and refuses the rest', () => {
    expect(parseGroupFilter('displayName eq "Marketing \\"EU\\""')).toEqual({
      attribute: 'displayName',
      value: 'Marketing "EU"',
    });
    expect(parseGroupFilter('externalId eq "00g1"')).toEqual({
      attribute: 'externalId',
      value: '00g1',
    });
    expect(parseGroupFilter(null)).toBeNull();
    expect(parseGroupFilter('members eq "x"')).toBe('invalid');
  });
});
