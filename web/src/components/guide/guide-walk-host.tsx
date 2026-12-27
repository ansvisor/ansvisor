'use client';

import dynamic from 'next/dynamic';
import { useWalk } from '@/lib/guide-walk';

const GuideWalk = dynamic(() => import('./guide-walk').then((m) => m.GuideWalk), { ssr: false });

/** The Guide's "Do it together" over the app; nothing is loaded until one is started. */
export function GuideWalkHost() {
  const place = useWalk();
  return place && <GuideWalk key={place.topic} place={place} />;
}
