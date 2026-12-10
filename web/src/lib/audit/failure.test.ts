import { describe, expect, it } from 'vitest';
import { ANSVISOR_BOT_GUIDE, auditFailure } from './failure';

/** Why an audit couldn't read its page, from the error the API kept on it. */
describe('auditFailure', () => {
  it('reads a bot wall’s answer as blocked', () => {
    for (const status of [401, 403, 405, 406, 429, 503]) {
      expect(auditFailure(`Failed to fetch page (status ${status})`)).toBe('blocked');
    }
  });

  it('reads a missing page, and a site that never answered or erred', () => {
    expect(auditFailure('Failed to fetch page (status 404)')).toBe('notFound');
    expect(auditFailure('Failed to fetch page (status 410)')).toBe('notFound');
    expect(auditFailure('Failed to fetch page (status 0)')).toBe('noAnswer');
    expect(auditFailure('Failed to fetch page (status 500)')).toBe('noAnswer');
    expect(auditFailure('Failed to fetch page (status 502)')).toBe('noAnswer');
  });

  it('tells anything else as it was kept', () => {
    expect(auditFailure('The audit was cut short.')).toBe('other');
    expect(auditFailure('The page nests its elements too deeply to read')).toBe('other');
    expect(auditFailure('Failed to fetch page (status 400)')).toBe('other');
    expect(auditFailure(null)).toBe('other');
    expect(auditFailure(undefined)).toBe('other');
  });

  it('points at the AnsvisorBot guide in the docs', () => {
    expect(ANSVISOR_BOT_GUIDE).toBe('https://docs.ansvisor.com/guides/ansvisor-bot');
  });
});
