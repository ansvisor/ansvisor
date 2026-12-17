// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JUST_IN_MS, useJustIn } from './use-just-in';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let lit: string[] = [];
function Probe({ ids, live }: { ids: ReadonlySet<string>; live: boolean }) {
  const result = useJustIn(ids, live);
  useEffect(() => {
    lit = [...result];
  }, [result]);
  return null;
}

let root: Root;
const show = (ids: string[], live: boolean) =>
  act(() => root.render(<Probe ids={new Set(ids)} live={live} />));

describe('useJustIn', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    lit = [];
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('lights the rows answered since the last read, for a while', () => {
    show(['a'], true);
    expect(lit).toEqual([]);
    show(['a', 'b'], true);
    expect(lit).toEqual(['b']);
    act(() => vi.advanceTimersByTime(JUST_IN_MS));
    expect(lit).toEqual([]);
  });

  it('lights nothing when the table is not filling', () => {
    show(['a'], false);
    show(['a', 'b'], false);
    expect(lit).toEqual([]);
  });
});
