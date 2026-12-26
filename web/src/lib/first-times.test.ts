import { describe, expect, it } from 'vitest';
import {
  citedPage,
  daysAfterStart,
  firstTimeState,
  firstTimesShape,
  furthestFirstTime,
  leavesAt,
  markName,
  nextFirstTime,
  parseFirstTimes,
  plainQuote,
  reachedCount,
  shownShape,
  type FirstTimeKind,
  type FirstTimes,
} from './first-times';

const SINCE = '2026-12-12T15:00:00Z';
const times = (
  first: Partial<Record<FirstTimeKind, string>> = {},
  over: Partial<FirstTimes> = {},
): FirstTimes => ({
  ...parseFirstTimes({
    since: SINCE,
    bots_connected: true,
    visits_connected: true,
    first: Object.fromEntries(Object.entries(first).map(([kind, at]) => [kind, { at }])),
  })!,
  ...over,
});
const ALL = {
  bot: '2026-12-14T09:42:00Z',
  mention: '2026-12-12T18:00:00Z',
  citation: '2026-12-19T03:21:00Z',
  visit: '2026-12-31T16:05:00Z',
};

describe('parseFirstTimes', () => {
  it('reads the function’s answer, and leaves out what it can’t', () => {
    const read = parseFirstTimes({
      since: SINCE,
      bots_connected: false,
      visits_connected: true,
      first: {
        mention: { at: ALL.mention, day_only: false, proof: { prompt: 'Best?', position: 2 } },
        visit: { at: 'soon' },
        other: { at: ALL.visit },
      },
    })!;
    expect(Object.keys(read.first)).toEqual(['mention']);
    expect(read.first.mention!.proof).toMatchObject({ prompt: 'Best?', position: 2, url: null });
    expect(read.botsConnected).toBe(false);
  });

  it('is null for the demo brand or a brand that can’t be seen', () => {
    expect(parseFirstTimes(null)).toBeNull();
    expect(parseFirstTimes({ since: 'x' })).toBeNull();
  });
});

describe('the days', () => {
  it('counts whole UTC days from the brand’s first, 0 on it', () => {
    expect(daysAfterStart(ALL.mention, SINCE)).toBe(0);
    // Less than 24 hours later, on the next day.
    expect(daysAfterStart('2026-12-13T01:00:00Z', SINCE)).toBe(1);
    expect(daysAfterStart(ALL.visit, SINCE)).toBe(19);
  });
});

describe('firstTimesShape', () => {
  const at = (iso: string) => Date.parse(iso);

  it('is the card for the first 30 days, then a line while something is missing', () => {
    expect(firstTimesShape(times(), at('2026-12-12T16:00:00Z'))).toBe('card');
    expect(firstTimesShape(times({ mention: ALL.mention }), at('2027-01-10T23:00:00Z'))).toBe(
      'card',
    );
    expect(firstTimesShape(times({ mention: ALL.mention }), at('2027-01-11T00:00:00Z'))).toBe(
      'line',
    );
  });

  it('stays a week after the last of the four, then takes no room', () => {
    expect(leavesAt(times(ALL))).toBe('2027-01-07T16:05:00.000Z');
    expect(firstTimesShape(times(ALL), at('2027-01-07T16:00:00Z'))).toBe('card');
    expect(firstTimesShape(times(ALL), at('2027-01-07T16:05:00Z'))).toBe('none');
    // A brand that reached them long ago never sees it.
    expect(firstTimesShape(times(ALL), at('2028-01-01T00:00:00Z'))).toBe('none');
  });

  it('follows the person’s choice: a card folds, a line opens, nothing stays nothing', () => {
    expect(shownShape('card', { closed: true, open: false })).toBe('line');
    expect(shownShape('card', { closed: false, open: true })).toBe('card');
    expect(shownShape('line', { closed: true, open: false })).toBe('line');
    expect(shownShape('line', { closed: true, open: true })).toBe('card');
    expect(shownShape('none', { closed: false, open: true })).toBe('none');
  });
});

describe('the steps', () => {
  it('says a source that isn’t connected, never "not yet"', () => {
    const off = times({}, { botsConnected: false, visitsConnected: false });
    expect(firstTimeState('bot', off, true)).toBe('off');
    expect(firstTimeState('bot', off, false)).toBe('locked');
    expect(firstTimeState('visit', off, true)).toBe('off');
    expect(firstTimeState('mention', off, true)).toBe('wait');
    // Reached stays reached when the source goes later.
    expect(firstTimeState('bot', { ...times(ALL), botsConnected: false }, false)).toBe('done');
  });

  it('puts the visits’ source first, then the first step the plan has', () => {
    const off = { botsConnected: false, visitsConnected: false };
    expect(nextFirstTime(times({}, off), true)).toBe('visit');
    expect(nextFirstTime(times({}, { botsConnected: false }), true)).toBe('bot');
    expect(nextFirstTime(times({}, { botsConnected: false }), false)).toBe('mention');
    expect(nextFirstTime(times(ALL), true)).toBeNull();
    const rest = { mention: ALL.mention, citation: ALL.citation, visit: ALL.visit };
    expect(nextFirstTime(times(rest, { botsConnected: false }), false)).toBeNull();
  });

  it('counts the reached and names the furthest', () => {
    expect(reachedCount(times({ bot: ALL.bot, mention: ALL.mention }))).toBe(2);
    expect(furthestFirstTime(times({ bot: ALL.bot, mention: ALL.mention }))).toBe('mention');
    expect(furthestFirstTime(times())).toBeNull();
  });
});

describe('the proof', () => {
  it('shows the answer’s words without Markdown, whole words only', () => {
    expect(
      plainQuote({
        quote: 'ptions: **Brewline** ships\n\n- [fast](https://x.example/a) and wel',
        quoteStart: false,
        quoteEnd: false,
      }),
    ).toBe('…Brewline ships - fast and…');
    expect(plainQuote({ quote: 'Brewline is one.', quoteStart: true, quoteEnd: true })).toBe(
      'Brewline is one.',
    );
    expect(plainQuote({ quote: null, quoteStart: true, quoteEnd: true })).toBeNull();
  });

  it('marks the brand’s name, in any case', () => {
    expect(markName('Try BREWLINE now', 'Brewline')).toEqual([
      { text: 'Try ', marked: false },
      { text: 'BREWLINE', marked: true },
      { text: ' now', marked: false },
    ]);
    expect(markName('Try it', 'Brewline')).toEqual([{ text: 'Try it', marked: false }]);
  });

  it('names a cited page by its path, the home page by its host', () => {
    expect(citedPage('https://www.brewline.example/products/kit')).toBe('/products/kit');
    expect(citedPage('https://www.brewline.example/')).toBe('brewline.example');
    expect(citedPage(null)).toBeNull();
  });
});
