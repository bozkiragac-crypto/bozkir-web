import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ values: [] as number[] }));

vi.mock('@/lib/db/client', () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => Promise.resolve([{ value: state.values.shift() ?? 0 }]),
      }),
    }),
  }),
}));

import { checkQuoteGuard, QUOTE_LIMITS } from '@/lib/quote-guard';

function counts(contact: number, hour: number, day: number, dup = 0) {
  state.values.push(contact, hour, day, dup);
}

let ipCounter = 0;
function uniqueIp() {
  ipCounter += 1;
  return `10.10.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

beforeEach(() => {
  state.values = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('quote guard', () => {
  it('kişi limitini uygular', async () => {
    const ip = uniqueIp();
    counts(2, 0, 0);
    await expect(
      checkQuoteGuard({ email: 'a@example.com', phone: '555', note: 'x', ip }),
    ).resolves.toEqual({ action: 'allow' });

    counts(3, 0, 0);
    await expect(
      checkQuoteGuard({ email: 'a@example.com', phone: '555', note: 'x', ip }),
    ).resolves.toEqual({ action: 'limit', reason: 'contact', count: 3 });
  });

  it('tek IP global kotayı tüketmeden kendi IP kotasında durur', async () => {
    expect(QUOTE_LIMITS.perIpPerHour).toBeLessThan(QUOTE_LIMITS.globalPerHour);
    const ip = uniqueIp();

    for (let i = 0; i < QUOTE_LIMITS.perIpPerHour; i++) {
      counts(0, 0, 0);
      await expect(
        checkQuoteGuard({ email: `u${i}@example.com`, phone: `555${i}`, note: '', ip }),
      ).resolves.toEqual({ action: 'allow' });
    }

    counts(0, 0, 0);
    await expect(
      checkQuoteGuard({ email: 'yeni@example.com', phone: '555999', note: '', ip }),
    ).resolves.toEqual({ action: 'limit', reason: 'ip', count: QUOTE_LIMITS.perIpPerHour });
  });

  it('global saat/gün limitlerini uygular', async () => {
    counts(0, QUOTE_LIMITS.globalPerHour, 0);
    await expect(
      checkQuoteGuard({ email: 'h@example.com', phone: '1', note: '', ip: uniqueIp() }),
    ).resolves.toMatchObject({ action: 'limit', reason: 'hour' });

    counts(0, 0, QUOTE_LIMITS.globalPerDay);
    await expect(
      checkQuoteGuard({ email: 'd@example.com', phone: '2', note: '', ip: uniqueIp() }),
    ).resolves.toMatchObject({ action: 'limit', reason: 'day' });
  });

  it('tekrar gönderimi sessizce yutar', async () => {
    counts(0, 0, 0, 1);
    await expect(
      checkQuoteGuard({ email: 'dup@example.com', phone: '3', note: '', ip: uniqueIp() }),
    ).resolves.toEqual({ action: 'duplicate' });
  });
});

describe('QUOTE_LIMITS env doğrulama', () => {
  it('geçersiz env değerleri korumayı kapatmaz, varsayılana döner', async () => {
    vi.stubEnv('QUOTE_GLOBAL_PER_HOUR', 'abc');
    vi.stubEnv('QUOTE_PER_CONTACT_PER_HOUR', '-1');
    vi.stubEnv('QUOTE_GLOBAL_PER_DAY', '0');
    vi.stubEnv('QUOTE_DEDUPE_MINUTES', 'Infinity');
    vi.stubEnv('QUOTE_PER_IP_PER_HOUR', 'NaN');

    vi.resetModules();
    const mod = await import('@/lib/quote-guard');

    expect(mod.QUOTE_LIMITS.globalPerHour).toBe(30);
    expect(mod.QUOTE_LIMITS.perContactPerHour).toBe(3);
    expect(mod.QUOTE_LIMITS.globalPerDay).toBe(200);
    expect(mod.QUOTE_LIMITS.dedupeMinutes).toBe(10);
    expect(mod.QUOTE_LIMITS.perIpPerHour).toBe(6);
  });
});
