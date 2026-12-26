import { ImageResponse } from 'next/og';
import { readFile } from 'fs/promises';
import path from 'path';
import { siteConfig } from '@/config/site';

export const runtime = 'nodejs';
export const alt = `${siteConfig.name}: ${siteConfig.shareImage.headline}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The brand's colors, as on ansvisor.com. */
const CREAM = '#F0EEEA';
const INK = '#1C1A17';
const SECONDARY = '#464442';
const GOLD = '#E3B66A';

async function loadLogoDataUrl() {
  const filePath = path.join(process.cwd(), 'public', 'logo_light_gold.svg');
  const buffer = await readFile(filePath);
  return `data:image/svg+xml;base64,${buffer.toString('base64')}`;
}

export default async function OpengraphImage() {
  const logoSrc = await loadLogoDataUrl();

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 80px',
        background: CREAM,
        color: INK,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          fontSize: 44,
          letterSpacing: -1.5,
        }}
      >
        <img src={logoSrc} alt="" width={72} height={72} />
        {siteConfig.name}
      </div>

      {/* Word by word, so the "&" can be gold and the line still wraps. */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: 24,
          maxWidth: 940,
          fontSize: 84,
          lineHeight: 1.08,
          letterSpacing: -3.5,
        }}
      >
        {siteConfig.shareImage.headline.split(' ').map((word, i) => (
          <span key={i} style={{ color: word === '&' ? GOLD : INK }}>
            {word}
          </span>
        ))}
      </div>

      <div
        style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 30, color: SECONDARY }}
      >
        <div style={{ width: 48, height: 6, borderRadius: 3, background: GOLD, display: 'flex' }} />
        {siteConfig.shareImage.platforms}
      </div>
    </div>,
    { ...size },
  );
}
