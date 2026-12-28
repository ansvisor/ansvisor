import { describe, expect, it } from 'vitest';
import { countRivalLeads, parseRivalLeads } from './rival-leads';

const answer = [
  { id: 'c2', name: 'Harbor', prompt_ids: ['p1'] },
  { id: 'c1', name: 'Northbound', prompt_ids: ['p1', 'p2', 7] },
  { id: 3, name: 'Broken' },
];

describe('parseRivalLeads', () => {
  it('lists the competitor ahead on the most prompts first and drops what is not one', () => {
    expect(parseRivalLeads(answer)).toEqual([
      { id: 'c1', name: 'Northbound', promptIds: ['p1', 'p2'] },
      { id: 'c2', name: 'Harbor', promptIds: ['p1'] },
    ]);
  });

  it('is null for a brand the caller cannot see', () => {
    expect(parseRivalLeads(null)).toBeNull();
  });
});

describe('countRivalLeads', () => {
  it('counts only the rows given and leaves out a competitor ahead on none of them', () => {
    const leads = parseRivalLeads(answer)!;
    expect(countRivalLeads(leads, [{ id: 'p2' }])).toEqual([
      { id: 'c1', name: 'Northbound', count: 1 },
    ]);
  });
});
