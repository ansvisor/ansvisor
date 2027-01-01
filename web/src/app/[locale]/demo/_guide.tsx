'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { GuideView } from '@/components/guide/guide-view';
import { buttonVariants } from '@/components/ui/button-variants';
import { dashboardNav } from '@/config/dashboard';
import { guideAreas, type GuideAreaId } from '@/lib/guide';
import { useDemoLock, type LockedThing } from './_lock';
import { DemoHeader, type DemoSection } from './_parts';

/** The app's pages the demo opens, by address. */
const OPENS: Record<string, DemoSection> = {
  '/dashboard/insights': 'visibility',
  '/dashboard/citations': 'citations',
  '/dashboard/prompts': 'prompts',
  '/dashboard/prompts/tracked': 'prompts',
  '/dashboard/competitors': 'competitors',
  '/dashboard/action-center': 'actions',
  '/dashboard/action-center/today': 'actions',
  '/dashboard/action-center/actions': 'actions',
};
/** What the sign-up dialog says for the others: the page's own, else its area's. */
const LOCKS: [string, LockedThing][] = [
  ['/dashboard/chat', 'ask'],
  ['/dashboard/mentions', 'mentions'],
  ['/dashboard/prompts/suggestions', 'suggestPrompts'],
  ['/dashboard/prompts/tracked', 'addPrompt'],
  ['/dashboard/prompts/topics', 'topics'],
  ['/dashboard/prompts/fan-outs', 'fanouts'],
  ['/dashboard/traffic', 'traffic'],
  ['/dashboard/agents', 'agents'],
  ['/dashboard/action-center/playbook', 'playbook'],
  ['/dashboard/action-center/signals', 'signals'],
  ['/dashboard/content', 'content'],
  ['/dashboard/audit', 'audit'],
  ['/dashboard/reports', 'reports'],
];
const lockOf = (path: string): LockedThing =>
  LOCKS.find(([page]) => path.startsWith(page))?.[1] ?? 'ask';

function DemoGuideLink({
  href,
  ...rest
}: {
  href: string;
  className?: string;
  'aria-label'?: string;
  children: ReactNode;
}) {
  const lock = useDemoLock();
  const [path, query] = href.split('?');
  // An address with more than its page is a tab the demo doesn't have: sign-up.
  const opens = query ? undefined : OPENS[path];
  if (opens) return <a href={`#${opens}`} {...rest} />;
  return <button type="button" onClick={() => lock(lockOf(path))} {...rest} />;
}

/** The areas of the demo's own menu, and Chat; the rest are the workspace's. */
const LEFT_OUT: ReadonlySet<GuideAreaId> = new Set<GuideAreaId>([
  'ads',
  'dashboards',
  'simulation',
]);
const AREAS = guideAreas(dashboardNav, {
  brandPrefs: { ecommerce: false },
  hiddenSections: new Set(),
  chatAgentic: true,
  canUse: () => true,
  ads: false,
  portfolio: false,
  mcp: false,
  settings: new Set(),
})
  .filter((area) => !LEFT_OUT.has(area.id))
  // The demo links to nothing but itself and sign-up.
  .map((area) => ({ ...area, docs: undefined }));

/** The app's Guide, whole: it is about the product, not about the sample. */
export function GuideDemoView() {
  const t = useTranslations('guide');
  const tAll = useTranslations();
  const lock = useDemoLock();
  const [openId, setOpenId] = useState<string>('prompts');
  const area = AREAS.find((each) => each.id === openId) ?? AREAS[0];
  return (
    <>
      <DemoHeader title={t('title')} subtitle={t('description')} />
      <GuideView
        areas={AREAS}
        area={area}
        onPick={setOpenId}
        lockedLabel={() => null}
        OpenLink={DemoGuideLink}
        openArea={
          <DemoGuideLink href={area.href ?? ''} className={buttonVariants({ size: 'sm' })}>
            {t('openArea', { area: tAll(area.label) })}
          </DemoGuideLink>
        }
        ask={() => lock('ask')}
        // Doing it on your own pages starts with having them.
        onDo={(_topic, href) => lock(lockOf(href))}
        canManage
        clientSending={false}
        inAddress={false}
      />
    </>
  );
}
