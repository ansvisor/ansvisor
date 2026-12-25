import { readFile } from 'fs/promises';
import path from 'path';
import { ImageResponse } from 'next/og';
import { isCloud } from '@/config/plans';
import { siteConfig } from '@/config/site';
import {
  checkedBetween,
  isComparisonId,
  isRead,
  type CompareAnswer,
  type Side,
} from '@/lib/public-tools/compare-readiness';
import { answer, askReadinessApi } from '../../../_api';

/**
 * GET /api/public/agent-readiness/compare/<id>/image: a shared comparison's
 * preview (#3848), in English like the page its link opens. Drawn from what
 * is kept; it reads neither site. Caches keep it an hour at most, so one
 * taken away stops showing here soon after.
 */
export const dynamic = 'force-dynamic';

/** The brand's colors, as on app/opengraph-image.tsx. */
const CREAM = '#F0EEEA';
const INK = '#1C1A17';
const SECONDARY = '#464442';
const GOLD = '#E3B66A';
const LINE = '#DAD7D0';

const LEVEL_NAMES = {
  reachable: 'Reachable',
  findable: 'Findable',
  readable: 'Readable',
  usable: 'Usable',
  buyable: 'Buyable',
};

/** The longest domain drawn whole on two lines. */
const shortened = (domain: string) => (domain.length > 44 ? `${domain.slice(0, 43)}…` : domain);

function SideCard({ side }: { side: Side }) {
  const read = isRead(side);
  const applying = read ? side.levels.filter((l) => l.status !== 'na') : [];
  const last = read ? applying[side.level - 1] : undefined;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: 505,
        height: 268,
        padding: '32px 34px',
        borderRadius: 24,
        border: `2px solid ${LINE}`,
        background: '#FFFFFF',
      }}
    >
      <div style={{ display: 'flex', fontSize: 30, wordBreak: 'break-all', color: SECONDARY }}>
        {shortened(side.domain)}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, whiteSpace: 'nowrap' }}>
        <span style={{ fontSize: read ? 50 : 36, letterSpacing: -1.5 }}>
          {read ? `Level ${side.level} of ${side.of}` : "Couldn't be read"}
        </span>
        {last && <span style={{ fontSize: 26 }}>{LEVEL_NAMES[last.key]}</span>}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        {applying.map((l, i) => (
          <div
            key={l.key}
            style={{
              flex: 1,
              height: 16,
              borderRadius: 8,
              background: read && i < side.level ? INK : CREAM,
              border: `3px solid ${read && i < side.level ? INK : read && i === side.level ? GOLD : CREAM}`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isCloud()) return answer(404, 'not_found');
  const { id } = await params;
  if (!isComparisonId(id)) return answer(404, 'gone');
  const { status, body } = await askReadinessApi('/comparison', { id }, request.headers);
  const found = body as CompareAnswer;
  if (found.code !== 'ready') return answer(status, found);

  const logo = await readFile(path.join(process.cwd(), 'public', 'logo_light_gold.svg'));
  const [from, to] = checkedBetween(found);
  const date = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).formatRange(from, to);

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '54px 80px',
        background: CREAM,
        color: INK,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 34 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the picture, not a page */}
        <img
          src={`data:image/svg+xml;base64,${logo.toString('base64')}`}
          alt=""
          width={54}
          height={54}
        />
        {siteConfig.name}
      </div>
      <div style={{ display: 'flex', fontSize: 52, letterSpacing: -1.5 }}>
        Which site do AI agents get further on?
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <SideCard side={found.site} />
        <SideCard side={found.rival} />
      </div>
      <div style={{ display: 'flex', fontSize: 26, color: SECONDARY }}>{`Checked ${date}`}</div>
    </div>,
    {
      width: 1200,
      height: 630,
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=3600' },
    },
  );
}
