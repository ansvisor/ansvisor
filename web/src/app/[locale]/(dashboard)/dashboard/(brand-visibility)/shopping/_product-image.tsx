'use client';

import { useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A title's first letter or digit, upper case, for the placeholder; '' for none. */
export function productInitial(title: string | null | undefined): string {
  const first = /[\p{L}\p{N}]/u.exec(title ?? '')?.[0];
  return first ? first.toLocaleUpperCase() : '';
}

/**
 * A product's photo from an AI answer or a catalog, from any host: the whole
 * product, fitted into the box (object-contain on a white plate, as shops
 * show them), never cropped to its middle or bottom. A photo missing, one
 * that fails to load, or one that loads empty (a 1×1 pixel) shows a
 * placeholder instead: a bag and the product's first letter. Read without a
 * referrer, straight from its host (no proxy).
 */
export function ProductImage({
  src,
  title,
  className,
  imgClassName,
}: {
  src: string | null | undefined;
  /** The product's name, for the placeholder's letter. */
  title: string | null | undefined;
  /** The box: its size or aspect, rounding, a border. */
  className?: string;
  imgClassName?: string;
}) {
  // The address that failed: another photo is tried again.
  const [failed, setFailed] = useState<string | null>(null);
  const shown = src && failed !== src ? src : null;
  const initial = productInitial(title);
  return (
    <div
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded',
        shown ? 'bg-white' : 'bg-muted/50',
        className,
      )}
    >
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element -- product photos from any host
        <img
          src={shown}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          // For a card's picture, when only the photo's own site may read it (lib/card-image.ts).
          data-photo-initial={initial}
          // An error before hydration is caught by the check on mount.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0 && img.currentSrc) setFailed(shown);
          }}
          onError={() => setFailed(shown)}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 1) setFailed(shown);
          }}
          className={cn('absolute inset-0 h-full w-full object-contain p-1', imgClassName)}
        />
      ) : (
        <span
          data-testid="product-image-placeholder"
          aria-hidden
          className="flex flex-col items-center gap-0.5 text-muted-foreground/60"
        >
          <ShoppingBag className="h-4 w-4" />
          {/* Drawn, not text: the row's text stays the product's name. */}
          {initial && (
            <span
              data-initial={initial}
              className="text-xs font-semibold leading-none after:content-[attr(data-initial)]"
            />
          )}
        </span>
      )}
    </div>
  );
}
