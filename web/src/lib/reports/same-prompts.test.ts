import { describe, expect, it } from 'vitest';
import { promptListChanged } from './same-prompts';

describe('promptListChanged', () => {
  it('is true when prompts came or went', () => {
    expect(promptListChanged({ samePrompts: 640, newPrompts: 3, droppedPrompts: 0 })).toBe(true);
    expect(promptListChanged({ samePrompts: 640, newPrompts: 0, droppedPrompts: 2 })).toBe(true);
  });

  it('is false for the same list, a brand with nothing before, and an older report', () => {
    expect(promptListChanged({ samePrompts: 640, newPrompts: 0, droppedPrompts: 0 })).toBe(false);
    expect(promptListChanged({ samePrompts: 0, newPrompts: 50, droppedPrompts: 0 })).toBe(false);
    expect(promptListChanged(undefined)).toBe(false);
  });
});
