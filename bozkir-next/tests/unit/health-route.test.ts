import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/client', () => ({
  hasDb: () => true,
  getDb: () => ({ execute: async () => undefined }),
}));
vi.mock('@/lib/storage/s3', () => ({
  ensureBucket: async () => undefined,
  storageConfigured: () => true,
}));
vi.mock('sharp', () => {
  const toBuffer = async () => Buffer.from('x');
  const webp = () => ({ toBuffer });
  return { default: () => ({ webp }) };
});

import { GET } from '@/app/api/health/route';

const TOKEN = 'test-health-token';

function request(path = '/api/health', headers: Record<string, string> = {}) {
  return new Request(`http://127.0.0.1:3000${path}`, { headers });
}

beforeEach(() => {
  process.env.HEALTHCHECK_TOKEN = TOKEN;
});

afterEach(() => {
  delete process.env.HEALTHCHECK_TOKEN;
});

describe('/api/health deep yetkilendirmesi', () => {
  it('token yoksa yalnızca hafif yanıt döner', async () => {
    const res = await GET(request('/api/health?deep=1'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.db).toBeUndefined();
  });

  it('query string token kabul etmez', async () => {
    const res = await GET(request(`/api/health?deep=1&token=${TOKEN}`));
    const body = await res.json();

    expect(body.db).toBeUndefined();
  });

  it('X-Healthcheck-Token başlığıyla deep yanıt verir', async () => {
    const res = await GET(request('/api/health?deep=1', { 'x-healthcheck-token': TOKEN }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, db: 'ok', storage: 'ok', image: 'ok' });
  });

  it('Authorization Bearer başlığıyla deep yanıt verir', async () => {
    const res = await GET(request('/api/health?deep=1', { authorization: `Bearer ${TOKEN}` }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.db).toBe('ok');
  });

  it('yanlış token deep ayrıntı sızdırmaz', async () => {
    const res = await GET(request('/api/health?deep=1', { 'x-healthcheck-token': 'yanlis' }));
    const body = await res.json();

    expect(body.db).toBeUndefined();
  });
});
