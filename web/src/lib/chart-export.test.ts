import { afterEach, describe, expect, it } from 'vitest';
import {
  chartBackground,
  chartFileName,
  fileNamePart,
  isoDay,
  pickChartSvg,
  serializeChartSvg,
} from './chart-export';

afterEach(() => {
  document.body.innerHTML = '';
});

function mount(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

describe('chartFileName', () => {
  const day = new Date(2026, 11, 3);

  it('names the chart, the brand and the day', () => {
    expect(chartFileName('visibility-trend', 'Acme Shoes', day, 'png')).toBe(
      'visibility-trend-acme-shoes-2026-12-03.png',
    );
    expect(chartFileName('mentions-trend', 'Acme', day, 'svg')).toBe(
      'mentions-trend-acme-2026-12-03.svg',
    );
  });

  it('leaves out a missing brand', () => {
    expect(chartFileName('visibility-trend', null, day, 'png')).toBe(
      'visibility-trend-2026-12-03.png',
    );
  });

  it('keeps file names safe', () => {
    expect(fileNamePart('  Café / Ünlü & Co.  ')).toBe('cafe-unlu-co');
    expect(fileNamePart('../../etc')).toBe('etc');
  });

  it('pads the day', () => {
    expect(isoDay(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});

describe('pickChartSvg', () => {
  it('takes the largest drawing, not a legend icon', () => {
    const root = mount(`
      <svg id="icon" width="10" height="10"></svg>
      <svg id="chart" width="600" height="320"><g><svg width="700" height="700"></svg></g></svg>
    `);
    expect(pickChartSvg(root)?.id).toBe('chart');
  });

  it('finds nothing without a chart', () => {
    expect(pickChartSvg(mount('<p>No data</p>'))).toBeNull();
  });
});

describe('chartBackground', () => {
  it('uses the first painted background up the tree', () => {
    const root = mount('<div style="background-color: rgb(20, 20, 20)"><span id="c"></span></div>');
    expect(chartBackground(root.querySelector('#c')!)).toBe('rgb(20, 20, 20)');
  });

  it('falls back to white', () => {
    expect(chartBackground(mount('<span></span>'))).toBe('#ffffff');
  });
});

describe('serializeChartSvg', () => {
  const chart = () =>
    mount(`
      <svg class="recharts-surface" width="400" height="200">
        <path class="stroke-primary" style="stroke: rgb(10, 20, 30); fill: none" d="M0 0L10 10"></path>
        <text style="fill: rgb(100, 100, 100)">Mon</text>
        <circle style="animation-name: ping" r="3"></circle>
        <image href="https://example.com/logo.png" width="10" height="10"></image>
      </svg>
    `).querySelector('svg')!;

  it('writes the computed colours in and puts the background first', () => {
    const { markup, width, height } = serializeChartSvg(chart(), { background: 'rgb(1, 2, 3)' });
    expect(width).toBe(400);
    expect(height).toBe(200);
    expect(markup.startsWith('<?xml')).toBe(true);
    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('viewBox="0 0 400 200"');
    expect(markup).toMatch(/<svg[^>]*><rect [^>]*fill="rgb\(1, 2, 3\)"/);
    expect(markup).toContain('stroke:rgb(10, 20, 30)');
    expect(markup).toContain('fill:rgb(100, 100, 100)');
    expect(markup).not.toContain('class=');
  });

  it('leaves animations out', () => {
    const { markup } = serializeChartSvg(chart(), { background: '#fff' });
    expect(markup).not.toContain('<circle');
  });

  it('keeps outside images in an SVG, not in a PNG', () => {
    expect(serializeChartSvg(chart(), { background: '#fff' }).markup).toContain('<image');
    expect(serializeChartSvg(chart(), { background: '#fff', forPng: true }).markup).not.toContain(
      '<image',
    );
  });

  it('leaves the chart on the page untouched', () => {
    const svg = chart();
    serializeChartSvg(svg, { background: '#fff' });
    expect(svg.querySelector('path')?.getAttribute('class')).toBe('stroke-primary');
    expect(svg.querySelector('rect')).toBeNull();
  });
});
