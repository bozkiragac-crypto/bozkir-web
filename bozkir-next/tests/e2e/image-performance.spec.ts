import { test, expect, gotoWithRetry } from './fixtures';

/**
 * Performans regresyonları: ilk ekranda yalnızca kritik görseller öncelikli
 * yüklenir; kapalı mega menü kategori görselini indirmez; galeri görselleri
 * ilk görsel dışında lazy kalır.
 */
test.describe('Görsel yükleme öncelikleri', () => {
  test('ana sayfa hero görseli yüksek öncelikle yüklenir', async ({ page }) => {
    await gotoWithRetry(page, '/tr');
    const heroImg = page.locator('[data-hero-parallax] img').first();
    await expect(heroImg).toBeVisible();
    await expect(heroImg).toHaveAttribute('fetchpriority', 'high');
    expect(await heroImg.getAttribute('loading')).not.toBe('lazy');
  });

  test('ürün listesinde yalnızca ilk kart öncelikli, kalanlar lazy', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const cards = page.locator('[data-product-card]');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThan(1);

    const firstImg = cards.nth(0).locator('img').first();
    const secondImg = cards.nth(1).locator('img').first();
    await expect(firstImg).toBeVisible();
    expect(await firstImg.getAttribute('loading')).not.toBe('lazy');
    await expect(secondImg).toHaveAttribute('loading', 'lazy');
  });

  test('kapalı mega menü kategori görselini yüklemez', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'Masaüstü menüsü mobil projede gizli');
    await gotoWithRetry(page, '/tr');
    await expect(page.locator('#mega-menu')).toBeAttached();
    await expect(page.locator('#mega-menu [data-mega-image]')).toHaveCount(0);

    await page.locator('header a[aria-controls="mega-menu"]').first().hover();
    await expect(page.locator('#mega-menu [data-mega-image]')).toHaveCount(1);
  });

  test('ürün galerisinde ana görsel öncelikli, diğerleri lazy', async ({ page, request }) => {
    const res = await request.get('/api/products?limit=100');
    const json = await res.json();
    const product = (json.items ?? []).find(
      (item: { images?: string[] }) => (item.images?.length ?? 0) > 1,
    );
    if (!product) test.skip(true, 'Birden fazla görselli ürün yok');

    await gotoWithRetry(page, `/tr/urunler/${product.slug}`);
    await expect(page.locator('main img[fetchpriority="high"]')).toHaveCount(1);
    expect(await page.locator('main img[loading="lazy"]').count()).toBeGreaterThan(0);
    await expect(page.locator('main img[loading="eager"]')).toHaveCount(1);
  });

  test('nginx AVIF ve WebP yanıtlarını ayrı cache’ler', async ({ request }) => {
    const res = await request.get('/api/products?limit=20');
    const json = await res.json();
    const image = (json.items ?? []).find(
      (item: { images?: string[] }) => (item.images?.length ?? 0) > 0,
    )?.images?.[0] as string | undefined;
    if (!image) {
      test.skip(true, 'Ürün görseli yok');
      return;
    }

    // Benzersiz URI, önceki koşulardan kalan edge cache'i atlatır.
    const url = `/_next/image?url=${encodeURIComponent(image)}&w=640&q=75&v=${Date.now()}`;
    const avifAccept = { Accept: 'image/avif,image/webp,image/*,*/*' };
    const webpAccept = { Accept: 'image/webp,image/*,*/*' };

    const avif1 = await request.get(url, { headers: avifAccept });
    expect(avif1.ok()).toBeTruthy();
    expect(avif1.headers()['content-type']).toContain('image/avif');

    const avif2 = await request.get(url, { headers: avifAccept });
    expect(avif2.headers()['x-cache-status']).toBe('HIT');

    const webp1 = await request.get(url, { headers: webpAccept });
    expect(webp1.headers()['content-type']).toContain('image/webp');
    expect(webp1.headers()['x-cache-status']).not.toBe('HIT');
  });
});
