import { afterEach, describe, it, expect, vi } from 'vitest';
import { isRateLimited, pickClientIp, resetRateLimit, RATE_WINDOW_SECONDS } from '@/lib/ratelimit';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ratelimit', () => {
  it('limit altında izin verir, aşınca engeller', () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(isRateLimited(key, 3)).toBe(false);
    expect(isRateLimited(key, 3)).toBe(true);
  });

  it('max<=0 devre dışı', () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 100; i++) expect(isRateLimited(key, 0)).toBe(false);
  });

  it('geçersiz max korumayı sessizce kapatmaz', () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(isRateLimited(key, Number.NaN)).toBe(false);
    expect(isRateLimited(key, Number.NaN)).toBe(true);
  });

  it('farklı anahtarlar bağımsız', () => {
    const a = `a-${Math.random()}`;
    const b = `b-${Math.random()}`;
    expect(isRateLimited(a, 1)).toBe(false);
    expect(isRateLimited(a, 1)).toBe(true);
    expect(isRateLimited(b, 1)).toBe(false);
  });

  it('reset sonrası sayaç sıfırdan başlar', () => {
    const key = `reset-${Math.random()}`;
    expect(isRateLimited(key, 1)).toBe(false);
    expect(isRateLimited(key, 1)).toBe(true);
    resetRateLimit(key);
    expect(isRateLimited(key, 1)).toBe(false);
  });

  it('pencere süresi saniye olarak okunabilir', () => {
    expect(RATE_WINDOW_SECONDS).toBeGreaterThan(0);
  });
});

describe('ratelimit env doğrulama', () => {
  it('geçersiz env limiti kapatmaz, varsayılana döner', async () => {
    vi.stubEnv('RATE_MAX_HITS', 'abc');
    vi.stubEnv('RATE_WINDOW_MS', '-5');
    vi.resetModules();
    const mod = await import('@/lib/ratelimit');

    const key = `env-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(mod.isRateLimited(key)).toBe(false);
    expect(mod.isRateLimited(key)).toBe(true);
    expect(mod.RATE_WINDOW_SECONDS).toBeGreaterThan(0);
  });
});

describe('pickClientIp proxy güveni', () => {
  it('varsayılan olarak proxy başlıklarına güvenmez', () => {
    vi.stubEnv('TRUSTED_PROXY', '');
    const h = new Headers({ 'x-real-ip': '203.0.113.7' });

    expect(pickClientIp(h)).toBe('unknown');
  });

  it('TRUSTED_PROXY=1 iken başlığı kullanır', () => {
    vi.stubEnv('TRUSTED_PROXY', '1');
    const h = new Headers({ 'x-real-ip': '203.0.113.7' });

    expect(pickClientIp(h)).toBe('203.0.113.7');
  });
});
