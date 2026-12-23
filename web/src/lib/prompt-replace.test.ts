import { expect, it } from 'vitest';
import { previewReplacements } from './prompt-replace';

const rows = ['C++ c++', 'xC++', '猫 猫咪', 'Cat', 'cat!'].map((text, i) => ({
  text,
  id: String(i),
}));
const preview = (find: string, replace: string, matchCase = false, wholeWord = false) =>
  previewReplacements(
    rows,
    rows.map((r) => r.text),
    { find, replace, matchCase, wholeWord },
    new Set(),
  );
it('takes the search and replacement literally, including dollar patterns', () => {
  expect(preview('C++', '$&')[0].after).toBe('$& $&');
  expect(preview('C++', 'X', true, true).map((r) => r.after)).toEqual(['X c++']);
  expect(preview('猫', '狗', false, true)[0].after).toBe('狗 猫咪');
  expect(preview('', 'X')).toEqual([]);
});
it('flags invalid results, unchanged duplicates and competing edits', () => {
  expect(preview('Cat', '')[0].reason).toBe('invalid');
  expect(preview('Cat', 'x'.repeat(501))[0].reason).toBe('invalid');
  expect(preview('Cat', ' C++  c++ ')[0].reason).toBe('duplicate');
  expect(preview('!', '')[0].reason).toBe('duplicate');
  const competing = [
    { id: 'a', text: 'A1' },
    { id: 'b', text: '1A' },
  ];
  const options = { find: 'A', replace: '', matchCase: true, wholeWord: false };
  const run = (skip: string[]) =>
    previewReplacements(competing, ['A1', '1A'], options, new Set(skip));
  expect(run([])[1].reason).toBe('duplicate');
  expect(run(['a'])[1].reason).toBeUndefined();
});
