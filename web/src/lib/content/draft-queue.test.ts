import { describe, expect, it, vi } from 'vitest';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { PlanRow } from '@/lib/content/plan';
import {
  canQueue,
  draftsThatFit,
  shownItem,
  stopReason,
  type QueuedDraft,
  type QueueStatus,
} from './draft-queue';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

const row = (over: object = {}) =>
  ({ action: 'create', opportunityId: 'o1', draft: null, ...over }) as PlanRow;
const item = (status: QueueStatus, error: string | null = null): QueuedDraft => ({
  id: 'q1',
  opportunityId: 'o1',
  draftId: null,
  status,
  error,
});

describe('the draft queue on the Plan', () => {
  it('takes new pages with no draft that aren’t in it', () => {
    expect(canQueue(row())).toBe(true);
    expect(canQueue(row(), item('failed'))).toBe(true);
    expect(canQueue(row(), item('waiting'))).toBe(false);
    expect(canQueue(row({ draft: { id: 'd1' } }))).toBe(false);
    expect(canQueue(row({ action: 'optimize' }))).toBe(false);
    expect(canQueue(row({ opportunityId: null }))).toBe(false);
  });

  it('counts the drafts the AI usage left pays for, only when it can be told', () => {
    const usage = { unlimited: false, percentUsed: 80, estimates: { writeThis: 6 } } as AiUsage;
    expect(draftsThatFit(usage)).toBe(3);
    expect(draftsThatFit({ ...usage, percentUsed: 100 })).toBe(0);
    expect(draftsThatFit({ ...usage, unlimited: true })).toBeNull();
    expect(draftsThatFit({ ...usage, creditsLeft: true })).toBeNull();
    expect(draftsThatFit({ ...usage, estimates: undefined })).toBeNull();
    expect(draftsThatFit(null)).toBeNull();
  });

  it('drops the note once the draft has moved on', () => {
    const draft = (status: string, writing = false) => row({ draft: { status, writing } });
    expect(shownItem(draft('in_review'), item('done'))).not.toBeNull();
    expect(shownItem(draft('ready'), item('done'))).toBeNull();
    expect(shownItem(draft('draft'), item('failed'))).not.toBeNull();
    expect(shownItem(draft('draft', true), item('failed'))).toBeNull();
    expect(shownItem(row(), item('stopped'))).not.toBeNull();
    expect(shownItem(draft('draft'), item('stopped'))).toBeNull();
    expect(shownItem(row(), undefined)).toBeNull();
  });

  it('says why one stopped, only by a reason it has words for', () => {
    expect(stopReason(item('stopped', 'ai_budget'))).toBe('ai_budget');
    expect(stopReason(item('stopped', 'other'))).toBeNull();
    expect(stopReason(item('failed', 'ai_budget'))).toBeNull();
  });
});
