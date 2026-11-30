import { SectionTabs } from '@/components/layout/section-tabs';

/**
 * Content's pages (Opportunities, Plan, Editor, Library) as tabs above each
 * page: the left menu has one line for Content. No wrapper around the page:
 * an open draft fills it as before.
 */
export default function ContentLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SectionTabs section="/dashboard/content" />
      {children}
    </>
  );
}
