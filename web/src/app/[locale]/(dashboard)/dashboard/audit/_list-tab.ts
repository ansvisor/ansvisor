/**
 * The Site Audit page's three tabs, each with its own address (Overview
 * plain, ?tab=pages, ?tab=issues), so a reload or a link opens the same one:
 * the auto-audit e-mail opens Pages, where the run's audits are. Issues is
 * the Opportunities inbox, so the address it had before (?tab=opportunities)
 * still opens it.
 */
export type AuditTab = 'overview' | 'pages' | 'issues';

/** The tab an address asks for; null for none or another value. */
export function parseAuditTab(value: string | null): AuditTab | null {
  if (value === 'overview' || value === 'pages' || value === 'issues') return value;
  return value === 'opportunities' ? 'issues' : null;
}

/** The address with `tab` set to the tab (Overview leaves it out), the rest of it kept. */
export function withAuditTab(href: string, tab: AuditTab): string {
  const url = new URL(href);
  if (tab === 'overview') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  return `${url.pathname}${url.search}${url.hash}`;
}
