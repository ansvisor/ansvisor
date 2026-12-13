import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_MAX_CALLS } from '../lib/sentiment-repair.js';
import { exitCodeOf, fileProgress, parseArgs } from './reanalyze-sentiment.js';

/**
 * The command line around the repair (lib/sentiment-repair.js, tested
 * there): its options, its progress file and its exit code.
 */

const TODAY = '2026-12-14';

describe('parseArgs', () => {
  it('needs --from, and runs through today by default with the default cap', () => {
    expect(() => parseArgs([], TODAY)).toThrow('--from is required');
    expect(parseArgs(['--from', '2026-12-12'], TODAY)).toMatchObject({
      from: '2026-12-12',
      to: TODAY,
      brandId: null,
      dryRun: false,
      maxCalls: DEFAULT_MAX_CALLS,
    });
  });

  it('reads every option, in both spellings', () => {
    expect(
      parseArgs(
        ['--from=2026-12-12', '--to', '2026-12-13', '--brand', 'b1', '--dry-run', '--max-calls=20'],
        TODAY,
      ),
    ).toMatchObject({
      from: '2026-12-12',
      to: '2026-12-13',
      brandId: 'b1',
      dryRun: true,
      maxCalls: 20,
    });
  });

  it('refuses a bad day, a range backwards, a bad cap and an unknown option', () => {
    expect(() => parseArgs(['--from', '2026-02-30'], TODAY)).toThrow("--from isn't a day");
    expect(() => parseArgs(['--from', '2026-13-01'], TODAY)).toThrow("--from isn't a day");
    expect(() => parseArgs(['--from', '2026-12-14', '--to', '2026-12-12'], TODAY)).toThrow(
      'is after --to',
    );
    expect(() => parseArgs(['--from', '2026-12-12', '--max-calls', '0'], TODAY)).toThrow(
      '--max-calls',
    );
    expect(() => parseArgs(['--from', '2026-12-12', '--force'], TODAY)).toThrow(
      'Unknown option: --force',
    );
  });
});

describe('exitCodeOf', () => {
  it('is 1 only when the run stopped because the models fail', () => {
    expect(exitCodeOf({ stopped: 'failing' })).toBe(1);
    expect(exitCodeOf({ stopped: 'cap' })).toBe(0);
    expect(exitCodeOf({ stopped: null })).toBe(0);
  });
});

describe('fileProgress', () => {
  it('starts empty without a file, and reads back what it saved', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reanalyze-sentiment-'));
    try {
      const path = join(dir, 'progress.json');
      const progress = fileProgress(path);
      expect(await progress.load()).toEqual({ brands: {} });
      await progress.save({ brands: { b1: { done: ['2026-12-12'] } } });
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
        brands: { b1: { done: ['2026-12-12'] } },
      });
      expect(await progress.load()).toEqual({ brands: { b1: { done: ['2026-12-12'] } } });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
