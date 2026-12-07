import { beforeEach, describe, expect, it, vi } from 'vitest';

const { resize, sharp } = vi.hoisted(() => {
  const resize = vi.fn(() => ({ jpeg: () => ({ toBuffer: async () => Buffer.from('jpeg') }) }));
  const sharp = vi.fn(() => ({ resize }));
  return { resize, sharp };
});

vi.mock('sharp', () => ({ default: sharp }));
vi.mock('@/config/site', () => ({
  siteConfig: { url: 'https://www.bozkiragac.com' },
}));

import { remoteImageToJpegDataUrl } from '@/lib/og-image';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  sharp.mockClear();
  resize.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

function okResponse(body = Buffer.from('img')) {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => body,
  };
}

describe('remoteImageToJpegDataUrl SSRF sertleştirmesi', () => {
  it('harici mutlak URL getirmez', async () => {
    const out = await remoteImageToJpegDataUrl('https://evil.example/x.jpg', 1200, 630);

    expect(out).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('protokol-göreli ve ters-eğik-çizgi yolları reddeder', async () => {
    await expect(remoteImageToJpegDataUrl('//evil.example/x.jpg', 1200, 630)).resolves.toBeNull();
    await expect(remoteImageToJpegDataUrl('/\\evil.example/x.jpg', 1200, 630)).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aynı kaynak /media yolunu mutlak adrese çevirip getirir', async () => {
    fetchMock.mockResolvedValue(okResponse());

    const out = await remoteImageToJpegDataUrl('/media/products/x.webp', 1200, 630);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://www.bozkiragac.com/media/products/x.webp');
    expect(init).toMatchObject({ redirect: 'manual', cache: 'no-store' });
    expect(out).toBe(`data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`);
  });

  it('yönlendirme yanıtını takip etmez', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 302,
      arrayBuffer: async () => Buffer.alloc(0),
    });

    const out = await remoteImageToJpegDataUrl('/media/products/x.webp', 1200, 630);

    expect(out).toBeNull();
  });

  it('data URI değerini olduğu gibi döndürür', async () => {
    const value = 'data:image/png;base64,AAAA';

    const out = await remoteImageToJpegDataUrl(value, 1200, 630);

    expect(out).toBe(value);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('çok büyük yanıtı işlemez', async () => {
    fetchMock.mockResolvedValue(okResponse(Buffer.alloc(9 * 1024 * 1024)));

    const out = await remoteImageToJpegDataUrl('/media/products/x.webp', 1200, 630);

    expect(out).toBeNull();
    expect(sharp).not.toHaveBeenCalled();
  });
});
