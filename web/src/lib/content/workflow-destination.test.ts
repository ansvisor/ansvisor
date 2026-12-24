import { describe, expect, it } from 'vitest';
import { webhookHost, workflowDestination } from './workflow-destination';

describe('webhookHost', () => {
  it('keeps the host name only, never the path, query or credentials', () => {
    expect(webhookHost('https://hooks.zapier.com/hooks/catch/123/abc?token=s3cret')).toBe(
      'hooks.zapier.com',
    );
    expect(webhookHost('https://user:pass@n8n.example.com:5678/webhook/x')).toBe('n8n.example.com');
  });

  it('reads nothing from an empty or broken address', () => {
    expect(webhookHost('')).toBeNull();
    expect(webhookHost(null)).toBeNull();
    expect(webhookHost('not a url')).toBeNull();
  });
});

describe('workflowDestination', () => {
  const row = {
    webhook_url: 'https://hook.eu1.make.com/abc',
    is_active: true,
    events: ['opportunity.sent'],
  };

  it('is ready for an active webhook that takes Opportunity sent events', () => {
    expect(workflowDestination(row)).toEqual({ ready: true, host: 'hook.eu1.make.com' });
  });

  it('is not ready without a webhook, when it is off, or without the event', () => {
    expect(workflowDestination(null)).toEqual({ ready: false, host: null });
    expect(workflowDestination({ ...row, is_active: false }).ready).toBe(false);
    expect(workflowDestination({ ...row, events: ['daily_pulse.created'] }).ready).toBe(false);
    expect(workflowDestination({ ...row, events: null }).ready).toBe(false);
  });
});
