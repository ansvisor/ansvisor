// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 00768: Perception's words are whole ones, from what the answer says. Read
 * from supabase/schema.sql, so a later definition that drops a rule fails too.
 */
const SCHEMA = readFileSync(join(__dirname, '../../../supabase/schema.sql'), 'utf8');

function body(name: string): string {
  const at = SCHEMA.lastIndexOf(`create or replace function public.${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  return SCHEMA.slice(at, SCHEMA.indexOf('$$;', at));
}

describe("Perception's words (00768)", () => {
  it('reads the capital dotted I as an i, in the answers, the questions and the names', () => {
    const lower = body('mention_lower');
    expect(lower).toContain("translate(p_text, 'İ', 'i')");
    expect(lower).toContain("U&'\\0307'");
    expect(body('mention_terms')).toContain('mention_lower(ch.chunk)');
    const refresh = body('refresh_mention_terms');
    expect(refresh).toContain('mention_lower(n)');
    expect(refresh).toContain('mention_lower(p.text)');
    expect(refresh).not.toMatch(/[^_]lower\((?:n|p\.text)\)/);
  });

  it("leaves out the sources in an answer's text", () => {
    expect(body('mention_terms')).toContain("mention_prose(coalesce(p_text, ''))");
    expect(body('mention_prose')).toContain('Sources');
  });

  it('drops filler words, and keeps a weak word only in a phrase', () => {
    for (const word of ['göre', 'üzerinden', 'doğrudan', 'best']) {
      expect(body('mention_stopword')).toContain(`'${word}'`);
    }
    for (const word of ['geniş', 'yüksek', 'büyük', 'ikinci']) {
      expect(body('mention_weak_word')).toContain(`'${word}'`);
    }
    expect(body('mention_terms')).toContain('where not public.mention_weak_word(word)');
  });

  it('touches no table and leaves the new functions to the server', () => {
    const file = readFileSync(
      join(__dirname, '../../../supabase/migrations/00768_perception_whole_words.sql'),
      'utf8',
    );
    expect(file).not.toMatch(/^\s*(?:create table|alter table|create index)\b/im);
    for (const fn of ['mention_lower', 'mention_weak_word', 'mention_prose']) {
      expect(file).toContain(
        `revoke all on function public.${fn}(text) from public, anon, authenticated;`,
      );
    }
  });
});
