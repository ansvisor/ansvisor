// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isRowOwnClick } from './row-click';

function row(html: string) {
  const table = document.createElement('table');
  table.innerHTML = `<tbody><tr>${html}</tr></tbody>`;
  document.body.append(table);
  return table.querySelector('tr')!;
}

describe('isRowOwnClick', () => {
  it('counts a click on a plain cell', () => {
    const tr = row('<td><span>Open Source AEO</span></td>');
    expect(isRowOwnClick({ target: tr.querySelector('span'), currentTarget: tr })).toBe(true);
  });

  it('leaves links, buttons, checkboxes and menus to themselves', () => {
    const tr = row(
      '<td><a href="/p">text</a><button><svg></svg></button>' +
        '<button role="checkbox"></button><div role="combobox"><span>Set status</span></div></td>',
    );
    for (const target of [
      tr.querySelector('a'),
      tr.querySelector('svg'),
      tr.querySelector('[role="checkbox"]'),
      tr.querySelector('[role="combobox"] span'),
    ]) {
      expect(isRowOwnClick({ target, currentTarget: tr })).toBe(false);
    }
  });

  it('ignores a click from a menu the row opened elsewhere on the page', () => {
    const tr = row('<td>cell</td>');
    const menu = document.createElement('div');
    menu.innerHTML = '<div role="menuitem">Pause</div><p>note</p>';
    document.body.append(menu);
    expect(isRowOwnClick({ target: menu.querySelector('p'), currentTarget: tr })).toBe(false);
  });

  it('ignores the end of a drag that selected text', () => {
    const tr = row('<td><span>text</span></td>');
    const target = tr.querySelector('span');
    expect(isRowOwnClick({ target, currentTarget: tr }, { isCollapsed: false })).toBe(false);
    expect(isRowOwnClick({ target, currentTarget: tr }, { isCollapsed: true })).toBe(true);
  });
});
