import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CSV_COLUMNS } from '../../../../scripts/open-dataset.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../../..');
const SCRIPT_PATH = resolve(REPO_ROOT, 'scripts/open-dataset.mjs');
const DATASET_CSV = resolve(REPO_ROOT, 'datasets/ai-visibility-demo/ai-visibility-demo.csv');
const DATASET_README = resolve(REPO_ROOT, 'datasets/ai-visibility-demo/README.md');

describe('open-dataset generator', () => {
  it('produces byte-for-byte deterministic CSV output with an empty environment', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'ansvisor-open-dataset-'));
    try {
      const firstPath = join(tempDir, 'run-1.csv');
      const secondPath = join(tempDir, 'run-2.csv');
      const cleanEnv = { PATH: process.env.PATH ?? '' };

      execFileSync(process.execPath, [SCRIPT_PATH, '--output', firstPath], { env: cleanEnv });
      execFileSync(process.execPath, [SCRIPT_PATH, '--output', secondPath], { env: cleanEnv });

      const first = readFileSync(firstPath, 'utf8');
      const second = readFileSync(secondPath, 'utf8');
      const checkedIn = readFileSync(DATASET_CSV, 'utf8');

      expect(first).toBe(second);
      expect(first).toBe(checkedIn);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('never imports database clients, env loaders, or network modules', () => {
    const source = readFileSync(SCRIPT_PATH, 'utf8');
    const forbidden = [
      'supabase',
      'dotenv',
      'process.env',
      'fetch(',
      'node:http',
      'node:https',
      'node:net',
      'node:tls',
      'prompt_results',
      'prompt_result_citations',
      'tracking_runs',
      './core.js',
    ];

    for (const token of forbidden) {
      expect(source, `unexpected reference to "${token}"`).not.toContain(token);
    }
  });

  it('matches documented columns and produces valid aggregate rows', () => {
    const csv = readFileSync(DATASET_CSV, 'utf8').trimEnd();
    const lines = csv.split('\n');
    expect(lines.length).toBe(121); // header + 30 days * 4 platforms

    const header = lines[0].split(',');
    expect(header).toEqual(CSV_COLUMNS);

    const readme = readFileSync(DATASET_README, 'utf8');
    for (const col of CSV_COLUMNS) {
      expect(readme, `column "${col}" missing from README`).toContain(`\`${col}\``);
    }

    const index = Object.fromEntries(header.map((col, i) => [col, i]));
    const platforms = new Set();
    const dates = new Set();

    for (const line of lines.slice(1)) {
      const cells = line.split(',');
      expect(cells).toHaveLength(header.length);

      dates.add(cells[index.date]);
      platforms.add(cells[index.platform]);
      expect(cells[index.date]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(cells[index.brand_domain]).toBe('brewline.example');

      const mentioned = Number(cells[index.brand_mentioned_count]);
      const answers = Number(cells[index.answers_count]);
      expect(mentioned).toBeGreaterThanOrEqual(0);
      expect(mentioned).toBeLessThanOrEqual(answers);

      const sentimentSum =
        Number(cells[index.sentiment_positive]) +
        Number(cells[index.sentiment_neutral]) +
        Number(cells[index.sentiment_negative]);
      expect(sentimentSum).toBe(mentioned);

      const mentionSum =
        Number(cells[index.brand_mentions]) + Number(cells[index.competitor_mentions]);
      expect(mentionSum).toBe(Number(cells[index.total_brand_mentions]));

      const citationSum =
        Number(cells[index.citations_brand]) +
        Number(cells[index.citations_competitor]) +
        Number(cells[index.citations_editorial]) +
        Number(cells[index.citations_review]) +
        Number(cells[index.citations_forum]);
      expect(citationSum).toBe(Number(cells[index.citations_total]));

      const visibility = Number(cells[index.visibility_pct]);
      expect(visibility).toBeGreaterThanOrEqual(0);
      expect(visibility).toBeLessThanOrEqual(100);

      const sov = Number(cells[index.share_of_voice_pct]);
      expect(sov).toBeGreaterThanOrEqual(0);
      expect(sov).toBeLessThanOrEqual(100);
    }

    expect(dates.size).toBe(30);
    expect([...platforms].sort()).toEqual([
      'chatgpt-web',
      'gemini-web',
      'google-aimode',
      'google-aio',
    ]);
  });
});
