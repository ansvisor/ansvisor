import { describe, expect, it } from 'vitest';
import { playbookPhaseTone } from './phase-tone';

const phase = (complete: number, total: number) => ({
  complete,
  steps: Array.from({ length: total }) as never[],
});

describe('playbookPhaseTone', () => {
  it('is green once every step is done', () => {
    expect(playbookPhaseTone(phase(2, 2), false)).toBe('good');
    expect(playbookPhaseTone(phase(2, 2), true)).toBe('good');
  });

  it('is amber while some steps are done', () => {
    expect(playbookPhaseTone(phase(6, 8), false)).toBe('neutral');
  });

  it('is amber on the phase the playbook is on, even with none done', () => {
    expect(playbookPhaseTone(phase(0, 2), true)).toBe('neutral');
  });

  it('is neutral before the phase starts', () => {
    expect(playbookPhaseTone(phase(0, 2), false)).toBe('none');
  });
});
