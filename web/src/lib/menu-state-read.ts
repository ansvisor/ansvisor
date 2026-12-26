import type { MenuStateAsk } from '@/lib/actions/menu-state';
import type { MenuState } from '@/lib/menu-dots';

/** getMenuState from the browser, through /api/menu-state rather than the server actions' queue. */
export async function getMenuState(brandId: string, ask: MenuStateAsk): Promise<MenuState | null> {
  const res = await fetch('/api/menu-state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, ...ask }),
  });
  if (!res.ok) return null;
  return ((await res.json()) as { state: MenuState | null }).state;
}
