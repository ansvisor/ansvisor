// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every dashboard card that draws data can be saved as a picture (#3892),
 * read from the code: a file that draws a chart, a table, bars or heat
 * colours has a CardImage (or a CardImageRow), or is named below with the
 * card that has it or why it needs none. A new data card gets one, or a
 * reason, before it ships.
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
  '(brand-visibility)/citations/_competitor-gaps.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_decay-tab.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_rise-tab.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_domains-table.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_google-vs-ai-tab.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_outreach-list.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_social-tab.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/citations/_youtube-tab.tsx': '(brand-visibility)/citations/page.tsx',
  '(brand-visibility)/mentions/_mentions-table.tsx':
    '(brand-visibility)/mentions/_mentions-tab.tsx',
  'competitors/_timeline-chart.tsx': 'competitors/_timeline-card.tsx',
  'prompts/_location-matrix.tsx': 'prompts/page.tsx',
  'prompts/topics/[id]/topic_charts.tsx': 'prompts/topics/[id]/page.tsx',
  'traffic/_ai-purchases.tsx': 'traffic/_ai-value.tsx',
  'traffic/_ai-value-chart.tsx': 'traffic/_ai-value.tsx',
  'traffic/_charts.tsx': 'traffic/page.tsx',
  'components/prompts/demand-bars.tsx': 'prompts/page.tsx',
  '(brand-visibility)/shopping/_best-sellers.tsx':
    '(brand-visibility)/shopping/_products-table.tsx',
  '(brand-visibility)/shopping/shopping_charts.tsx': '(brand-visibility)/shopping/page.tsx',
  'audit/_charts.tsx': 'audit/page.tsx',
  'content/editor/[draftId]/_impact-conversions.tsx': 'content/editor/[draftId]/_impact-tab.tsx',
  'content/editor/[draftId]/_impact-results.tsx': 'content/editor/[draftId]/_impact-tab.tsx',
  'content/library/_library-table.tsx': 'content/library/page.tsx',
  'content/plan/_plan-table.tsx': 'content/plan/page.tsx',
  'content/plan/_shopping-opportunities.tsx': 'content/plan/page.tsx',
  'simulation/_agents-map.tsx': 'simulation/_result-parts.tsx',
  'simulation/_agents-result-cards.tsx': 'simulation/_result-parts.tsx',
  'simulation/_own-page.tsx': 'simulation/_result-parts.tsx',
  'simulation/_prediction.tsx': 'simulation/_result-parts.tsx',
  'simulation/_results-personas.tsx': 'simulation/_result-parts.tsx',
  'simulation/_results-prompts.tsx': 'simulation/_result-parts.tsx',
  'simulation/_results-summary.tsx': 'simulation/_result-parts.tsx',
  'simulation/_results-topics.tsx': 'simulation/_result-parts.tsx',
  'simulation/_what-if.tsx': 'simulation/_result-parts.tsx',
  'components/action-center/action-table.tsx': 'action-center/actions/page.tsx',
  'components/action-center/kpi-sparkline.tsx': 'action-center/kpis/page.tsx',
  'components/action-center/kpi-table.tsx': 'action-center/kpis/page.tsx',
  'components/action-center/scorecard-table.tsx': 'components/action-center/summary-scorecard.tsx',
  'components/action-center/signal-table.tsx': 'action-center/signals/page.tsx',
};

/** Draws with bars or tables, and is no card of the brand's data: file → what it is. */
const NO_PICTURE: Record<string, string> = {
  '(brand-visibility)/insights/_answer-export.tsx': "the export's progress",
  '(brand-visibility)/insights/_business-hub-import.tsx': 'an import preview',
  'content/editor/[draftId]/_attach.tsx': 'a dialog to pick a page',
  'brands/new/page.tsx': "a new brand's setup form",
  'prompts/_add-locations-dialog.tsx': "a dialog, with the plan's allowance",
  'prompts/_keyword-import.tsx': "how much of the person's own keyword list is used",
  'prompts/_prompts-guide.tsx': "a first-steps guide's progress",
  'prompts/_first-prompts.tsx': 'a progress bar over the list to pick from',
  'reports/_scheduled-reports.tsx': 'a list of schedules to open',
  'reports/page.tsx': 'a list of reports to open',
  'simulation/_journey-panel.tsx': 'one question of the journey map, which has a picture itself',
  'simulation/_run-card.tsx': "a simulation's progress",
  'components/action-center/action-board.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-board.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-page.tsx': 'tasks to open',
  'components/action-center/playbook/playbook-step.tsx': 'tasks to open',
  'components/action-center/today/today-board.tsx': 'tasks to open',
  'components/chat/agents/agent-detail.tsx': "an agent's AI allowance",
  'components/chat/run/why-parts.tsx': "part of Chat's answer, which exports on its own",
  'components/content/new-content-dialog.tsx': 'a dialog',
  'components/content/opportunity-unsteady.tsx':
    "labels and a small card in an opportunity's panel",
  'components/first-run/segmented-progress.tsx': "a run's progress",
  'components/onboarding-guide/spotlight.tsx': 'the guide over the app',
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

describe('cards that draw data', () => {
  it('finds them', () => {
    expect(drawing.length).toBeGreaterThan(50);
  });

  it('can each be saved as a picture, or say why not', () => {
    const named = new Set([...Object.keys(PART_OF), ...Object.keys(NO_PICTURE)]);
    expect(
      without.filter((name) => !named.has(name)),
      'Add <CardImage> to the card (components/card-image.tsx), or name the file here with why it has none.',
    ).toEqual([]);
  });

  it('names no file that has its own picture, or no longer draws data', () => {
    const named = [...Object.keys(PART_OF), ...Object.keys(NO_PICTURE)];
    expect(named.filter((name) => !without.includes(name))).toEqual([]);
    expect(new Set(named).size).toBe(named.length);
  });

  it('keeps the picture on the card a file is part of', () => {
    for (const [file, card] of Object.entries(PART_OF)) {
      const code = readFileSync(
        join(card.startsWith('components/') ? SRC : DASHBOARD, card),
        'utf8',
      );
      expect(HAS_PICTURE.test(code), `${card}, which ${file} is part of`).toBe(true);
    }
  });
});
