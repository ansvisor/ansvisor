'use client';

import { useEffect } from 'react';
import { signalTitle, TAB_DOT_COLOR } from '@/lib/tab-signal';

const SIZE = 64;

/** The page's own icon with a gold dot at its bottom corner, as a data URL. */
function iconWithDot(href: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(image, 0, 0, SIZE, SIZE);
      ctx.beginPath();
      ctx.arc(SIZE * 0.78, SIZE * 0.78, SIZE * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = TAB_DOT_COLOR;
      ctx.fill();
      ctx.lineWidth = SIZE * 0.06;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      try {
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = href;
  });
}

/**
 * The browser tab's live signal: "(N)" before the title and a gold dot on the
 * icon while N things need you (lib/tab-signal). The title is set again
 * whenever a page sets its own, and both go back at 0 or on leaving.
 */
export function TabSignal({ count }: { count: number }) {
  useEffect(() => {
    const apply = () => {
      const next = signalTitle(document.title, count);
      if (next !== document.title) document.title = next;
    };
    apply();
    const title = document.querySelector('title');
    const observer = new MutationObserver(apply);
    if (title) observer.observe(title, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      document.title = signalTitle(document.title, 0);
    };
  }, [count]);

  useEffect(() => {
    if (count <= 0) return;
    const icon = document.querySelector<HTMLLinkElement>(
      'link[rel~="icon"]:not([data-tab-signal])',
    );
    if (!icon) return;
    let cancelled = false;
    let added: HTMLLinkElement | null = null;
    void iconWithDot(icon.href).then((url) => {
      if (cancelled || !url) return;
      added = document.createElement('link');
      added.rel = 'icon';
      added.type = 'image/png';
      added.href = url;
      added.setAttribute('data-tab-signal', '');
      document.head.appendChild(added);
    });
    return () => {
      cancelled = true;
      added?.remove();
    };
  }, [count]);

  return null;
}
