import { describe, expect, it } from 'vitest';
import { cleanAnswerText } from './answer-text.js';

describe('cleanAnswerText', () => {
  it("drops the marks around AI Mode's highlighted passages, not their words", () => {
    expect(
      cleanAnswerText(
        'Rents run [Highlight start] from **$900 to $1,200** [Highlight end] .\u2060Acme +1',
      ),
    ).toBe('Rents run from **$900 to $1,200**.\u2060Acme +1');
    expect(cleanAnswerText('[Vurgu başlangıcı] Acme ve Globex [Vurgu sonu] öne çıkıyor.')).toBe(
      'Acme ve Globex öne çıkıyor.',
    );
  });

  it("drops the page's own lines from an AI Mode answer", () => {
    const text =
      'Prices vary.\u2060Acme +1\n\nCihazınızdan\n\nGoogle, artık telefonunuzdan veya bilgisayarınızdan gönderilen son konumu kullanıyor. Cihazınızın ayarlarına bakın.\n\nTümünü gösterDaha az göster\n\nPick a street.';
    expect(cleanAnswerText(text)).toBe('Prices vary.\u2060Acme +1\n\nPick a street.');
  });

  it('keeps such a line in any other answer, and other words in brackets', () => {
    for (const text of [
      'Press\nTümünü göster\nto see them.',
      'Dear [Your name], welcome to [Your city].',
    ]) {
      expect(cleanAnswerText(text)).toBe(text);
    }
  });

  it("gives ChatGPT's inner link the address of the source with its words as title", () => {
    const sources = [
      { title: 'Flats in  Austin', url: 'https://acme.com/austin' },
      { title: 'Homes', url: 'https://acme.com/a' },
      { title: 'Homes', url: 'https://globex.com/b' },
      { title: 'Offices', url: 'javascript:alert(1)' },
    ];
    expect(
      cleanAnswerText(
        '- [**Flats in Austin**](turn12search3)\n- [Homes](turn1search0)\n- [Offices](turn1search1)\n- [See it](turn1search2turn1view0)',
        sources,
      ),
    ).toBe('- [**Flats in Austin**](https://acme.com/austin)\n- Homes\n- Offices\n- See it');
  });

  it('keeps real links, and reads entity tags as their names', () => {
    expect(cleanAnswerText('[Acme](https://acme.com) and <Entity value="Globex"/>')).toBe(
      '[Acme](https://acme.com) and Globex',
    );
    expect(cleanAnswerText('')).toBe('');
  });
});
