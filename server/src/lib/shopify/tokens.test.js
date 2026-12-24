import { describe, expect, it, vi } from 'vitest';
import { ConnectorHttpError } from '../../connectors/http.js';
import {
  ShopifyGrantError,
  credentialsFrom,
  exchangeCode,
  freshGrant,
  scopesMatch,
} from './tokens.js';

/**
 * A shop's expiring grant (#1266): the code exchanged with `expiring=1`, the
 * pair refreshed before it ends and saved before use, and a refused grant
 * told apart from a passing failure.
 */

const CONFIG = { apiKey: 'key', apiSecret: 'secret' };
const SHOP = 'acme-outdoor.myshopify.com';
const NOW = new Date('2026-12-24T12:00:00Z');
const ANSWER = {
  access_token: 'shpat_new',
  refresh_token: 'shprt_new',
  expires_in: 3600,
  refresh_token_expires_in: 7776000,
  scope: 'read_products',
};

describe('exchangeCode', () => {
  it('posts the code as a form, asking for an expiring token', async () => {
    const request = vi.fn(async () => ({ status: 200, data: ANSWER }));
    const credentials = await exchangeCode({ shop: SHOP, code: 'c0de' }, CONFIG, {
      request,
      now: NOW,
    });
    expect(request).toHaveBeenCalledWith(`https://${SHOP}/admin/oauth/access_token`, {
      method: 'POST',
      form: { client_id: 'key', client_secret: 'secret', code: 'c0de', expiring: '1' },
    });
    expect(credentials).toEqual({
      accessToken: 'shpat_new',
      refreshToken: 'shprt_new',
      expiresAt: '2026-12-24T13:00:00.000Z',
      refreshExpiresAt: '2027-03-24T12:00:00.000Z',
      scope: 'read_products',
    });
  });

  it('calls only a shop’s own domain', async () => {
    const request = vi.fn();
    await expect(
      exchangeCode({ shop: 'evil.example.com', code: 'c' }, CONFIG, { request }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('says a used code is refused, and lets a passing failure through', async () => {
    const used = vi.fn(async () => {
      throw new ConnectorHttpError('http_error', 'POST answered 400', { status: 400 });
    });
    await expect(
      exchangeCode({ shop: SHOP, code: 'c' }, CONFIG, { request: used }),
    ).rejects.toBeInstanceOf(ShopifyGrantError);
    const down = vi.fn(async () => {
      throw new ConnectorHttpError('unreachable', 'down');
    });
    await expect(
      exchangeCode({ shop: SHOP, code: 'c' }, CONFIG, { request: down }),
    ).rejects.toBeInstanceOf(ConnectorHttpError);
  });

  it('refuses an answer without an expiring pair', () => {
    expect(() => credentialsFrom({ access_token: 'shpat' }, NOW)).toThrow(ShopifyGrantError);
  });
});

describe('freshGrant', () => {
  const live = {
    accessToken: 'shpat_old',
    refreshToken: 'shprt_old',
    expiresAt: '2026-12-24T12:30:00.000Z',
  };

  it('uses a token with time left as it is', async () => {
    const request = vi.fn();
    const save = vi.fn();
    expect(await freshGrant(SHOP, live, CONFIG, { save, request, now: NOW })).toBe(live);
    expect(request).not.toHaveBeenCalled();
  });

  it('refreshes one about to end, and saves the new pair before it is used', async () => {
    const order = [];
    const request = vi.fn(async (_url, opts) => {
      order.push(['refresh', opts.form]);
      return { status: 200, data: ANSWER };
    });
    const save = vi.fn(async (c) => order.push(['save', c.refreshToken]));
    const soon = { ...live, expiresAt: '2026-12-24T12:04:00.000Z' };
    const next = await freshGrant(SHOP, soon, CONFIG, { save, request, now: NOW });
    expect(next.accessToken).toBe('shpat_new');
    expect(order).toEqual([
      [
        'refresh',
        {
          client_id: 'key',
          client_secret: 'secret',
          grant_type: 'refresh_token',
          refresh_token: 'shprt_old',
        },
      ],
      ['save', 'shprt_new'],
    ]);
  });

  it('says a refused refresh token means reconnecting', async () => {
    const request = vi.fn(async () => {
      throw new ConnectorHttpError('auth', 'refused', { status: 401 });
    });
    await expect(
      freshGrant(SHOP, { ...live, expiresAt: '' }, CONFIG, { save: vi.fn(), request, now: NOW }),
    ).rejects.toBeInstanceOf(ShopifyGrantError);
  });
});

describe('scopesMatch', () => {
  it('takes products read access, and nothing more', () => {
    expect(scopesMatch('read_products')).toBe(true);
    expect(scopesMatch('read_products,write_products')).toBe(false);
    expect(scopesMatch('read_orders')).toBe(false);
    expect(scopesMatch('')).toBe(false);
  });
});
