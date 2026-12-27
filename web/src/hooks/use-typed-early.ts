'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Keeps what a person typed (or the browser filled in) before React ran on
 * the page. The form is in the page's HTML and can be typed into at once, but
 * React hears nothing until it has loaded: its state stays empty, and the next
 * render empties the box again. So the boxes are read once, as the form comes
 * to life, before anything renders over them.
 *
 * `setters` go by the inputs' ids. Returns the form's ref.
 */
export function useTypedEarly(
  setters: Record<string, (value: string) => void>,
): RefObject<HTMLFormElement | null> {
  const form = useRef<HTMLFormElement>(null);
  const first = useRef(setters);
  useLayoutEffect(() => {
    for (const [id, set] of Object.entries(first.current)) {
      const input = form.current?.elements.namedItem(id);
      // A box still as the page wrote it, such as an invited address, stays the form's own.
      if (input instanceof HTMLInputElement && input.value !== input.defaultValue) {
        set(input.value);
      }
    }
  }, []);
  return form;
}
