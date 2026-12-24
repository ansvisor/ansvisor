import { after } from 'next/server';
import { API_BASE_URL } from '@/config/api';

/**
 * A brand's stored shopping cards matched again (00577) after what a card is
 * matched with changed: its name or other names (Settings › General) or its
 * competitors. A card's brand (own, competitor or other) is decided when it
 * is stored, so without this the Shelf kept saying "You're not on this shelf"
 * beside cards stored under an old name. The API matches the cards in the
 * background (server/src/lib/shopping-card-rematch.js); this asks for it
 * after the response is sent and never throws. A brand's domain changes ask
 * for it through the citation recount (brand-domain.ts).
 *
 * Called only after the brand's row was written under the person's own
 * session (its row rules), so the brand is one they may change.
 */
export function scheduleShoppingCardRematch(brandId: string | null | undefined): void {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !brandId) return;
  after(async () => {
    try {
      await fetch(`${API_BASE_URL}/api/internal/rematch-shopping-cards`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cronSecret}`,
        },
        body: JSON.stringify({ brandId }),
      });
    } catch (err) {
      console.error('[shopping-card-rematch] request failed', err);
    }
  });
}
