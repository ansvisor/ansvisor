// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every dashboard card that draws data can be saved as a picture (#3892),
 * read from the code: a file that draws a chart, a table, bars or heat
 * colours has a CardImage (or a CardImageRow), or is named below with the
 * card that has it, why it needs none, or that its page's turn is still to
 * come. A new data card gets one, or a reason, before it ships.
 *
 * It reads whole files: a second card in a file that already has a picture
 * isn't caught.
 */

const SRC = join(__dirname, '..');
const DASHBOARD = join(SRC, 'app/[locale]/(dashboard)/dashboard');
const COMPONENTS = join(SRC, 'components');

/** What drawing data looks like: a chart, a table, heat colours, a bar as wide as its figure. */
const DRAWS_DATA =
  /from 'recharts'|<table[\s>]|<Table[\s>]|<Sparkline[\s/>]|HEAT_SHADES|HEAT_PILL|amberHeat|style=\{\{[^}]*\b(?:width|height|flexGrow)\s*:[^}]*(?:%|\*|\/)/;
const HAS_PICTURE = /<CardImage(?:Row)?[\s>]/;

/** Drawn inside another file's card, which has the picture: file → that card's file. */
const PART_OF: Record<string, string> = {
  '(brand-visibility)/insights/_charts.tsx': '(brand-visibility)/insights/_trend-card.tsx',
  '(brand-visibility)/insights/_chosen-first.tsx': '(brand-visibility)/insights/_rivals-card.tsx',
  '(brand-visibility)/mentions/_brand-shape-chart.tsx':
    '(brand-visibility)/mentions/_brand-shape.tsx',
  '(brand-visibility)/mentions/_trend-chart.tsx': '(brand-visibility)/mentions/_trend-card.tsx',
  '(brand-visibility)/citations/_decay-tab.tsx': '(brand-visibility)/citations/page.tsx',
  'competitors/_timeline-chart.tsx': 'competitors/_timeline-card.tsx',
  'prompts/_location-matrix.tsx': 'prompts/page.tsx',
  'prompts/topics/[id]/topic_charts.tsx': 'prompts/topics/[id]/page.tsx',
  'traffic/_ai-value-chart.tsx': 'traffic/_ai-value.tsx',
  'traffic/_charts.tsx': 'traffic/page.tsx',
  'components/prompts/demand-bars.tsx': 'prompts/page.tsx',
};

/** Pages whose turn is still to come, by the step of #3892 that brings them. Only gets shorter. */
const LATER: Record<string, string[]> = {
  '3: the rest of Overview, Mentions and Citations': [
    '(brand-visibility)/citations/_decay-drawer.tsx',
    '(brand-visibility)/citations/_domains-table.tsx',
    '(brand-visibility)/citations/_google-vs-ai-tab.tsx',
    '(brand-visibility)/citations/_outreach-list.tsx',
    '(brand-visibility)/citations/_social-tab.tsx',
    '(brand-visibility)/citations/_youtube-tab.tsx',
    '(brand-visibility)/insights/_kpi-cards.tsx',
    '(brand-visibility)/insights/_metric-breakdown-sheet.tsx',
    '(brand-visibility)/insights/lost/_lost-view.tsx',
    '(brand-visibility)/mentions/_mentions-table.tsx',
    'citations/url/page.tsx',
  ],
  '4: Product Visibility, Site Audit, Content, Action Center': [
    '(brand-visibility)/shopping/_categories-table.tsx',
    '(brand-visibility)/shopping/_product-detail.tsx',
    '(brand-visibility)/shopping/_products-table.tsx',
    '(brand-visibility)/shopping/page.tsx',
    '(brand-visibility)/shopping/shopping_charts.tsx',
    'audit/_charts.tsx',
    'audit/_opportunities-table.tsx',
    'audit/_pages-table.tsx',
    'components/audit/target-prompts.tsx',
    'content/editor/[draftId]/_impact-conversions.tsx',
    'content/editor/[draftId]/_impact-results.tsx',
    'content/library/_library-table.tsx',
    'content/page.tsx',
    'content/plan/_plan-table.tsx',
    'content/plan/_shopping-opportunities.tsx',
    'components/action-center/action-table.tsx',
    'components/action-center/affected-tab.tsx',
    'components/action-center/kpi-sparkline.tsx',
    'components/action-center/kpi-table.tsx',
    'components/action-center/scorecard-table.tsx',
    'components/action-center/signal-table.tsx',
    'components/action-center/topic-targets.tsx',
  ],
  '5: Chat': ['components/agent/agent-chart.tsx'],
  '6: dashboards and Portfolio': ['portfolio/_work-tab.tsx', 'portfolio/page.tsx'],
  '7: Reports and Ads': [
    'ads/_campaigns.tsx',
    'ads/_opportunities.tsx',
    'ads/_overview.tsx',
    'reports/[id]/_report-body.tsx',
    'components/reports/impact-report.tsx',
  ],
};

/** Draws with bars or tables, and is no card of the brand's data: file → what it is. */
const NO_PICTURE: Record<string, string> = {
  '(brand-visibility)/insights/_answer-export.tsx': "the export's progress",
  '(brand-visibility)/insights/_business-hub-import.tsx': 'an import preview',
  'content/editor/[draftId]/_attach.tsx': 'a dialog to pick a page',
  'brands/new/page.tsx': "a new brand's setup form",
  'prompts/_add-locations-dialog.tsx': "a dialog, with the plan's allowance",
  'prompts/_prompts-guide.tsx': "a first-steps guide's progress",
  'reports/_scheduled-reports.tsx': 'a list of schedules to open',
  'reports/page.tsx': 'a list of reports to open',
  'components/action-center/action-board.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-board.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-page.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-step.tsx': 'tasks to open',
  'components/action-center/today/setup-section.tsx': 'tasks to open',
  'components/action-center/today/today-board.tsx': 'tasks to open',
  'components/action-center/today/today-parts.tsx': 'tasks to open',
  'components/chat/agents/agent-detail.tsx': "an agent's AI allowance",
  'components/content/new-content-dialog.tsx': 'a dialog',
  'components/first-run/segmented-progress.tsx': "a run's progress",
  'components/pitch/convert-pitch-dialog.tsx': 'a dialog',
  'components/prompts/bulk-import-prompts.tsx': 'an import preview',
  'components/ui/table.tsx': 'the table every card draws with',
};

/** Whole folders with no data card: settings are forms and lists, admin is Ansvisor's staff. */
const NO_PICTURE_FOLDERS = [
  'settings/',
  'admin/',
  'components/settings/',
  'components/chat-access/',
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
  });
}

const nameOf = (path: string) =>
  relative(path.startsWith(DASHBOARD) ? DASHBOARD : SRC, path)
    .split(sep)
    .join('/');

const drawing = [...sources(DASHBOARD), ...sources(COMPONENTS)].flatMap((path) => {
  const code = readFileSync(path, 'utf8');
  return DRAWS_DATA.test(code) ? [{ name: nameOf(path), picture: HAS_PICTURE.test(code) }] : [];
});
const without = drawing
  .filter((file) => !file.picture)
  .map((file) => file.name)
  .filter((name) => !NO_PICTURE_FOLDERS.some((folder) => name.startsWith(folder)));
const later = Object.values(LATER).flat();

describe('cards that draw data', () => {
  it('finds them', () => {
    expect(drawing.length).toBeGreaterThan(50);
  });

  it('can each be saved as a picture, or say why not', () => {
    const named = new Set([...Object.keys(PART_OF), ...later, ...Object.keys(NO_PICTURE)]);
    expect(
      without.filter((name) => !named.has(name)),
      'Add <CardImage> to the card (components/card-image.tsx), or name the file here with why it has none.',
    ).toEqual([]);
  });

  it('names no file that has its own picture, or no longer draws data', () => {
    const named = [...Object.keys(PART_OF), ...later, ...Object.keys(NO_PICTURE)];
    expect(named.filter((name) => !without.includes(name))).toEqual([]);
    expect(new Set(named).size).toBe(named.length);
  });

  it('keeps the picture on the card a file is part of', () => {
    for (const [file, card] of Object.entries(PART_OF)) {
      const code = readFileSync(join(DASHBOARD, card), 'utf8');
      expect(HAS_PICTURE.test(code), `${card}, which ${file} is part of`).toBe(true);
    }
  });
});
