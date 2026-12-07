import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchProductImageRaw } = vi.hoisted(() => ({
  fetchProductImageRaw: vi.fn(),
}));

vi.mock('@/lib/data/catalog', async () => {
  const actual = await vi.importActual<typeof import('@/lib/data/catalog')>('@/lib/data/catalog');
  return { ...actual, fetchProductImageRaw };
});

import { GET } from '@/app/api/image/route';

const ID = '11111111-1111-1111-1111-111111111111';

function request(path = `/api/image?id=${ID}&i=0`) {
  return new Request(`https://www.bozkiragac.com${path}`);
}

beforeEach(() => {
  fetchProductImageRaw.mockReset();
});

describe('/api/image güvenli yönlendirme', () => {
  it.each([
    '//evil.com/x.webp',
    '/\\evil.com/x.webp',
    '/%5cevil.com/x.webp',
    'https://evil.com/x.webp',
  ])('tehlikeli değer için yönlendirme yapmaz: %s', async (value) => {
    fetchProductImageRaw.mockResolvedValue(value);

    const res = await GET(request());

    expect(res.status).toBe(404);
    expect(res.headers.get('location')).toBeNull();
  });

  it('kendi /media yolunu aynı kaynağa yönlendirir', async () => {
    fetchProductImageRaw.mockResolvedValue('/media/products/x.webp');

    const res = await GET(request());

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://www.bozkiragac.com/media/products/x.webp');
  });

  it('data URL yanıtına nosniff başlığı ekler', async () => {
    fetchProductImageRaw.mockResolvedValue('data:image/png;base64,AAAA');

    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
