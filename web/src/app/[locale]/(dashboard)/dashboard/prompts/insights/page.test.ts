import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirect = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
}));

import PromptsInsightsPage from './page';
import SimilarTopicsPage from '../similar-topics/page';

describe('the removed Volumes routes', () => {
  beforeEach(() => redirect.mockClear());

  it('sends Prompts › Volumes to Tracked Prompts', () => {
    PromptsInsightsPage();
    expect(redirect).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  });

  it('sends Similar Topics to Tracked Prompts', () => {
    SimilarTopicsPage();
    expect(redirect).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  });
});
