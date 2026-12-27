import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upsert, from, warn } = vi.hoisted(() => {
  const upsert = vi.fn();
  return { upsert, from: vi.fn(() => ({ upsert })), warn: vi.fn() };
});
vi.mock('../config/supabase.js', () => ({ default: { from } }));
vi.mock('./logger.js', () => ({ logger: { warn } }));

const { saveNameNote } = await import('./name-notes.js');

const args = (type) => ({
  promptResultId: 'r1',
  promptId: 'p1',
  brandId: 'b1',
  createdAt: '2026-12-28T06:00:00Z',
  aiResponse: { text: 'Tarnwick.', citations: [], entities: [{ name: 'Tarnwick', type }] },
  mentionCount: 1,
  brandInfo: { brandName: 'Tarnwick', domains: ['tarnwick.example'] },
});

beforeEach(() => {
  vi.clearAllMocks();
  upsert.mockResolvedValue({ error: null });
});

describe('saveNameNote', () => {
  it('keeps one row for a flagged answer, dated as the answer', async () => {
    expect(await saveNameNote(args('city'))).toBe(true);
    expect(from).toHaveBeenCalledWith('prompt_result_name_notes');
    expect(upsert).toHaveBeenCalledWith(
      {
        prompt_result_id: 'r1',
        prompt_id: 'p1',
        brand_id: 'b1',
        reason: 'place',
        host: null,
        created_at: '2026-12-28T06:00:00Z',
      },
      { onConflict: 'prompt_result_id', ignoreDuplicates: true },
    );
  });

  it('writes nothing for the others', async () => {
    expect(await saveNameNote(args('company'))).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it('never throws: a failed write or a missing table leaves the answer as it is', async () => {
    upsert.mockResolvedValue({ error: { message: 'relation does not exist' } });
    expect(await saveNameNote(args('city'))).toBe(false);
    upsert.mockRejectedValue(new Error('network'));
    expect(await saveNameNote(args('city'))).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
