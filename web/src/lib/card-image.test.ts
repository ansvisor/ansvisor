import { afterEach, describe, expect, it } from 'vitest';
import {
  cardTitle,
  composePicture,
  faviconDomain,
  fitContent,
  freezeStyles,
  logoInitial,
  openNames,
  pageSvg,
  pickedTabs,
  pictureScale,
  rangeCovers,
  stripControls,
} from './card-image';

/**
 * A card as a picture (#3892): what goes in and what stays out, how a table
 * that scrolls sideways is opened up, and the drawing's document. The pixels
 * are the browser's: checked by eye on a page, not here.
 */

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.className = '';
});

function mount(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root.firstElementChild as HTMLElement;
}

const card = () =>
  mount(`
    <div data-card>
      <div id="header">
        <div data-slot="card-title">You vs. rivals</div>
        <span data-card-image="skip" role="img">?</span>
        <div role="tablist">
          <button role="tab" aria-selected="true">Visibility</button>
          <button role="tab" aria-selected="false">Position</button>
        </div>
        <button aria-label="Save as a picture"><svg></svg></button>
      </div>
      <p>Named in answers</p>
      <table><tbody>
        <tr><td>Acme <span class="sr-only">yours</span></td><td>64%</td><td><button data-slot="button">Add</button></td></tr>
      </tbody></table>
      <ul><li><button>4 more</button></li></ul>
      <a href="https://acme.example"><svg></svg></a>
      <a href="/dashboard/prompts">Best shoes</a>
      <div data-card-image="keep"><button aria-pressed="true">Earned 41%</button></div>
    </div>`);

const picture = {
  meta: 'Acme · Last 30 days',
  footer: true,
  logo: null,
  rows: (start: number, end: number, total: number | string) => `Rows ${start}–${end} of ${total}`,
};

describe('what the picture says', () => {
  it('reads the title and the picked tab', () => {
    expect(cardTitle(card())).toBe('You vs. rivals');
    expect(pickedTabs(card())).toEqual(['Visibility']);
  });

  it('heads the picture with them, the brand and the dates', () => {
    const page = composePicture(card(), picture);
    expect(page.querySelector('p')?.textContent).toBe('You vs. rivals · Visibility');
    expect(page.textContent).toContain('Acme · Last 30 days');
    // The title is said once.
    expect(page.textContent?.match(/You vs\. rivals/g)).toHaveLength(1);
  });

  it('takes the title handed in when the card has none', () => {
    const page = composePicture(mount('<div data-card><p>61</p></div>'), {
      ...picture,
      title: 'Visibility',
    });
    expect(page.querySelector('p')?.textContent).toBe('Visibility');
  });

  it('leaves the card on screen as it was', () => {
    const onScreen = card();
    const before = onScreen.outerHTML;
    composePicture(onScreen, picture);
    expect(onScreen.outerHTML).toBe(before);
  });
});

describe('stripControls', () => {
  it('takes out controls, help and screen-reader text, and what they leave empty', () => {
    const el = card();
    stripControls(el);
    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.textContent).not.toMatch(/\?|yours|Add|4 more|Position/);
    expect(el.querySelector('ul')).toBeNull();
    // An icon that only opens a site.
    expect(el.querySelectorAll('a')).toHaveLength(1);
  });

  it('takes a search box out whole, with the magnifier lying over it', () => {
    const el = mount(
      '<div><div class="row"><div class="relative"><svg class="pointer-events-none absolute"></svg><input type="search"></div></div><p>Best shoes <svg></svg></p></div>',
    );
    stripControls(el);
    expect(el.querySelector('.row')).toBeNull();
    expect(el.querySelectorAll('svg')).toHaveLength(1);
    expect(el.textContent).toContain('Best shoes');
  });

  it('keeps the content, an emptied cell and what a card keeps', () => {
    const el = card();
    stripControls(el);
    expect(el.textContent).toContain('Best shoes');
    expect(el.textContent).toContain('Earned 41%');
    expect(el.querySelectorAll('td')).toHaveLength(3);
  });
});

describe('words a table keeps in a button', () => {
  it('keeps a sortable heading and a status, and drops the table’s own controls', () => {
    const root = mount(`<div><table>
      <thead><tr><th><button>Visibility<svg></svg></button></th></tr></thead>
      <tbody><tr><td><button>Tracked</button></td><td><button data-slot="button">Edit</button></td>
        <td><button aria-label="Open"><svg></svg></button></td></tr></tbody></table></div>`);
    stripControls(root);
    expect(root.querySelector('th')?.textContent).toBe('Visibility');
    expect(root.querySelectorAll('td')[0].textContent).toBe('Tracked');
    expect(root.textContent).not.toContain('Edit');
    expect(root.querySelectorAll('button[aria-label]')).toHaveLength(0);
  });
});

describe('a box round several cards', () => {
  const box = () =>
    mount(`<div data-card="box"><p data-card-image="skip">Key figures</p>
      <div><div data-slot="card-title">Visits</div><p>1,204</p></div></div>`);

  it('keeps each card’s title, under the title handed in', () => {
    const page = composePicture(box(), { ...picture, title: 'AI Traffic' });
    expect(page.querySelector('p')?.textContent).toBe('AI Traffic');
    expect(page.textContent).toContain('Visits');
    expect(page.textContent).not.toContain('Key figures');
  });
});

it('puts a row that slides sideways on more lines, so every card is in it', () => {
  const rail = mount(
    '<div data-card="box"><div data-card-image="wrap" id="rail"><p>1</p><p>2</p></div></div>',
  );
  const row = composePicture(rail, picture).querySelector<HTMLElement>('#rail')!;
  expect(row.style.flexWrap).toBe('wrap');
  expect(row.style.overflow).toBe('visible');
  expect(rail.querySelector<HTMLElement>('#rail')!.style.flexWrap).toBe('');
});

it('leaves a title’s help text out of it', () => {
  const root = mount(
    '<div><div data-slot="card-title">Sources<button>?<span class="sr-only">Where from</span></button><span hidden>Where from</span></div></div>',
  );
  expect(cardTitle(root)).toBe('Sources');
});

it('reads a tab’s count apart from its name', () => {
  const root = mount(
    '<div><div role="tablist"><button role="tab" aria-selected="true">Orders<span>12</span></button></div></div>',
  );
  expect(pickedTabs(root)).toEqual(['Orders 12']);
});

describe('an avatar still loading its logo', () => {
  it('goes in with the logo only, and with its initials when it has none', () => {
    const root = mount(`<div>
      <span><img data-slot="avatar-image" alt="Acme"><b data-slot="avatar-fallback">A</b></span>
      <span><b data-slot="avatar-fallback">N</b></span></div>`);
    stripControls(root);
    expect(root.textContent?.trim()).toBe('N');
    expect(root.querySelectorAll('img')).toHaveLength(1);
  });
});

describe('the footer and the logo', () => {
  it('signs with Ansvisor, in the theme on screen', () => {
    const light = composePicture(card(), picture);
    expect(light.textContent).toContain('ansvisor.com');
    expect(light.querySelector('img')?.getAttribute('src')).toBe('/logo_light_gold.svg');
    document.documentElement.className = 'dark';
    const dark = composePicture(card(), picture);
    expect(dark.querySelector('img')?.getAttribute('src')).toBe('/logo_dark_gold.svg');
  });

  it('names Ansvisor nowhere for a white-label workspace, and shows its logo', () => {
    const logo = 'data:image/png;base64,AA==';
    const page = composePicture(card(), { ...picture, footer: false, logo });
    expect(page.innerHTML.toLowerCase()).not.toContain('ansvisor');
    expect(page.querySelector('img')?.getAttribute('src')).toBe(logo);
    const bare = composePicture(card(), { ...picture, footer: false });
    expect(bare.querySelector('img')).toBeNull();
  });
});

describe('a long table', () => {
  const rows = (count: number, extra = '') =>
    Array.from({ length: count }, (_, i) => `<tr><td>Row ${i + 1}</td><td>1</td></tr>${extra}`);
  const long = (body: string[], after = '') =>
    mount(
      `<div data-card><div><div data-slot="table-container"><table><tbody>${body.join('')}</tbody></table></div>${after}</div></div>`,
    );
  const shown = (page: HTMLElement) =>
    Array.from(page.querySelectorAll('tr'), (row) => row.cells[0].textContent);

  it('keeps its first 20 rows and says so under it', () => {
    const page = composePicture(long(rows(100)), picture);
    expect(shown(page)).toHaveLength(20);
    expect(shown(page).at(-1)).toBe('Row 20');
    expect(page.querySelector('[data-slot="table-container"] + p')?.textContent).toBe(
      'Rows 1–20 of 100',
    );
  });

  it('counts every page’s rows, from the page open, in place of the pager', () => {
    const pager =
      '<div data-slot="table-pager" data-start="100" data-total="23394"><span>101–200 of 2000</span></div>';
    const page = composePicture(long(rows(100), pager), picture);
    expect(page.textContent).toContain('Rows 101–120 of 23394');
    expect(page.textContent).not.toContain('101–200');
  });

  it('puts it in a card’s own count, and takes no other table’s', () => {
    const count =
      '<div><span data-slot="table-count" data-total="500+">100 of 500+ pages</span></div>';
    const page = composePicture(long(rows(100), count), picture);
    expect(page.querySelector('[data-slot="table-count"]')?.textContent).toBe('Rows 1–20 of 500+');

    const other = `<div><table><tbody>${rows(2).join('')}</tbody></table>${count}</div>`;
    const both = composePicture(long(rows(100), other), picture);
    expect(both.textContent).toContain('Rows 1–20 of 100');
    expect(both.textContent).toContain('100 of 500+ pages');
  });

  it('leaves a table of 20 rows, and counts no group heading or open details', () => {
    expect(composePicture(long(rows(20)), picture).textContent).not.toContain('Rows 1');
    const open = '<tr><td colspan="2"><table><tbody><tr><td>x</td></tr></tbody></table></td></tr>';
    const page = composePicture(long(rows(20, open)), picture);
    expect(page.textContent).toContain('Row 20');
    expect(page.textContent).not.toContain('Rows 1');
  });
});

describe('fitContent', () => {
  it('widens the picture until a sideways table shows whole', () => {
    const page = mount(
      '<div style="width:400px"><div id="box" style="overflow-x:auto"></div></div>',
    );
    const box = page.querySelector<HTMLElement>('#box')!;
    const width = () => Number.parseFloat(page.style.width);
    page.getBoundingClientRect = () => ({ width: width() }) as DOMRect;
    // Half of the picture's width, holding a table of 500.
    Object.defineProperty(box, 'clientWidth', { get: () => width() / 2 });
    Object.defineProperty(box, 'scrollWidth', { get: () => Math.max(500, width() / 2) });
    fitContent(page);
    expect(width()).toBe(1000);
    expect(box.style.overflow).toBe('visible');
  });
});

describe('openNames', () => {
  it('gives a cut name its room, up to a limit, and leaves the rest', () => {
    const page = mount(`<div><table><tbody><tr>
      <td id="name" style="max-width:176px"><span style="text-overflow:ellipsis">Northbound Roasters</span></td>
      <td id="long" style="max-width:176px"><span style="text-overflow:ellipsis">A very long one</span></td>
      <td id="whole" style="max-width:176px"><span style="text-overflow:ellipsis">Acme</span></td>
    </tr></tbody></table></div>`);
    const size = (id: string, scroll: number) => {
      const cell = page.querySelector<HTMLElement>(`#${id}`)!;
      cell.getBoundingClientRect = () => ({ width: 176 }) as DOMRect;
      Object.defineProperty(cell.firstElementChild!, 'clientWidth', { value: 100 });
      Object.defineProperty(cell.firstElementChild!, 'scrollWidth', { value: scroll });
      return cell;
    };
    const cells = [size('name', 130), size('long', 2000), size('whole', 100)];
    openNames(page);
    expect(cells.map((cell) => cell.style.width)).toEqual(['207px', '416px', '']);
    expect(cells.map((cell) => cell.style.maxWidth)).toEqual(['none', 'none', '176px']);
  });
});

describe('logos', () => {
  it('knows the favicon service’s addresses, and no other', () => {
    expect(faviconDomain('https://www.google.com/s2/favicons?domain=acme.com&sz=128')).toBe(
      'acme.com',
    );
    expect(faviconDomain('https://acme.com/s2/favicons?domain=x.com')).toBeNull();
    expect(faviconDomain('/logo_light.svg')).toBeNull();
  });

  it('draws the first letter of a name', () => {
    expect(logoInitial('çınar kahve')).toBe('Ç');
    expect(logoInitial('…')).toBe('');
  });
});

describe('freezeStyles and pageSvg', () => {
  it('writes the look in, shared by equal elements, without links or handlers', () => {
    const page = mount(
      '<div><a href="https://acme.example" title="x" onclick="a()" style="color: rgb(1, 2, 3)">A</a><b>1 &amp; 2</b><b>3</b></div>',
    );
    const { css } = freezeStyles(page);
    expect(css).toContain('color:rgb(1, 2, 3)');
    expect(page.querySelector('a')?.attributes).toHaveLength(1);
    const [first, second] = Array.from(page.querySelectorAll('b'));
    expect(first.className).toBe(second.className);

    const svg = pageSvg(page, css, 300, 200);
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(parsed.documentElement.getAttribute('width')).toBe('300');
    expect(svg).toContain('http://www.w3.org/1999/xhtml');
    expect(svg).not.toContain('acme.example');
  });
});

describe('rangeCovers', () => {
  it('takes only the font files the text needs', () => {
    expect(rangeCovers('U+0000-00FF, U+0131', 'Acme')).toBe(true);
    expect(rangeCovers('U+0400-045F', 'Acme')).toBe(false);
    expect(rangeCovers('U+4??', 'Ж')).toBe(true);
    expect(rangeCovers('', 'Acme')).toBe(true);
  });
});

describe('pictureScale', () => {
  it('draws at twice the size, less for a picture past what a canvas holds', () => {
    expect(pictureScale(1000, 600)).toBe(2);
    const scale = pictureScale(1200, 12000);
    expect(1200 * scale * 12000 * scale).toBeLessThanOrEqual(16_000_001);
  });
});

describe('what a card says about its layout and its details', () => {
  it('reads the picked chip of a radio group, never how the list is laid out', () => {
    const root = mount(`
      <div data-card>
        <div role="group" data-card-image="skip"><button aria-pressed="true">List</button></div>
        <div role="tablist" data-card-image="skip"><button role="tab" aria-selected="true">Priority list</button></div>
        <div role="radiogroup"><button role="radio" aria-checked="true">Not audited 12</button></div>
      </div>`);
    expect(pickedTabs(root)).toEqual(['Not audited 12']);
  });

  it('keeps a row that opens, without its arrow', () => {
    const root = mount(`
      <div data-card>
        <button data-card-image="keep">HTTPS <span>Strong</span><svg data-card-image="skip"></svg></button>
        <p>Your plan: <button>Upgrade</button></p>
      </div>`);
    stripControls(root);
    expect(root.querySelector('svg')).toBeNull();
    expect(root.textContent).toContain('HTTPS Strong');
    expect(root.textContent).not.toContain('Upgrade');
  });
});
