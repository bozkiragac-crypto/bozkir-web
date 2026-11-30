import { test, expect, gotoWithRetry } from './fixtures';

test.describe('Vitrin, galeri ve gezinme iyileştirmeleri', () => {
  test('vitrin kartı lightbox açar ve sağ/sol gezinir', async ({ page }) => {
    await gotoWithRetry(page, '/tr');
    const tile = page.locator('#vitrin button[aria-haspopup="dialog"]').first();
    if ((await tile.count()) === 0) test.skip(true, 'Vitrin bölümü yok');

    await tile.scrollIntoViewIfNeeded();
    await tile.click();

    const dialog = page.locator('[role="dialog"][data-lenis-prevent]');
    await expect(dialog).toBeVisible();
    // Sayaç kaldırıldı; gezinme, dialog'un erişilebilir adının (görsel başlığı)
    // değişmesiyle doğrulanır.
    const firstLabel = await dialog.getAttribute('aria-label');
    expect(firstLabel).toBeTruthy();

    await dialog.getByRole('button', { name: 'Sonraki', exact: true }).click();
    await expect.poll(() => dialog.getAttribute('aria-label')).not.toBe(firstLabel);

    await dialog.getByRole('button', { name: 'Önceki', exact: true }).click();
    await expect.poll(() => dialog.getAttribute('aria-label')).toBe(firstLabel);
  });

  test('ürün galerisi okları ve klavye ile gezinir', async ({ page, request }) => {
    const res = await request.get('/api/products?limit=100');
    const json = await res.json();
    const product = (json.items ?? []).find(
      (item: { images?: string[] }) => (item.images?.length ?? 0) > 1,
    );
    if (!product) test.skip(true, 'Birden fazla görselli ürün yok');

    await gotoWithRetry(page, `/tr/urunler/${product.slug}`);
    const current = page.locator('button[aria-current="true"]:visible').first();
    await expect(current).toHaveAttribute('aria-label', /^1 \//);

    const next = page.locator('[aria-label="Sonraki görsel"]:visible').first();
    await next.click();
    await expect(page.locator('button[aria-current="true"]:visible').first()).toHaveAttribute(
      'aria-label',
      /^2 \//,
    );

    // Odak oktayken klavye ile geri dön.
    await next.focus();
    await next.press('ArrowLeft');
    await expect(page.locator('button[aria-current="true"]:visible').first()).toHaveAttribute(
      'aria-label',
      /^1 \//,
    );
  });

  test('galeride geciken scroll olayı klavye gezinmesini bozmaz', async ({ page, request }) => {
    const res = await request.get('/api/products?limit=100');
    const json = await res.json();
    const product = (json.items ?? []).find(
      (item: { images?: string[] }) => (item.images?.length ?? 0) > 1,
    );
    if (!product) test.skip(true, 'Birden fazla görselli ürün yok');

    await gotoWithRetry(page, `/tr/urunler/${product.slug}`);
    const current = () => page.locator('button[aria-current="true"]:visible').first();
    await expect(current()).toHaveAttribute('aria-label', /^1 \//);

    const next = page.locator('[aria-label="Sonraki görsel"]:visible').first();
    await next.click();
    await expect(current()).toHaveAttribute('aria-label', /^2 \//);

    // Yumuşak kaydırma hedefe ulaşsın; eski olay taklidi böylece gerçek yarışı kurar.
    const trackIndex = () =>
      page.evaluate(() => {
        const track = Array.from(document.querySelectorAll('button[aria-label^="1 /"]'))
          .map((slide) => slide.parentElement as HTMLElement | null)
          .find((el) => el && el.clientWidth > 0 && el.scrollWidth > el.clientWidth);
        return track ? Math.round(track.scrollLeft / track.clientWidth) : null;
      });
    await expect.poll(async () => (await trackIndex()) ?? 1).toBe(1);

    // Yumuşak kaydırma sırasında geç gelen eski scroll olayını taklit et.
    await page.evaluate(() => {
      const track = Array.from(document.querySelectorAll('button[aria-label^="1 /"]'))
        .map((slide) => slide.parentElement as HTMLElement | null)
        .find((el) => el && el.clientWidth > 0 && el.scrollWidth > el.clientWidth);
      if (!track) return;
      track.style.scrollBehavior = 'auto';
      track.scrollLeft = 0;
      track.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await expect(current()).toHaveAttribute('aria-label', /^2 \//);

    await next.focus();
    await next.press('ArrowLeft');
    await expect(current()).toHaveAttribute('aria-label', /^1 \//);
  });

  test('sayfalama en üstten açılır', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const nextPage = page.getByRole('link', { name: 'Sonraki', exact: true });
    if ((await nextPage.count()) === 0) test.skip(true, 'Tek sayfa ürün');

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await nextPage.last().click();
    await page.waitForURL(/sayfa=2/);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 8_000 })
      .toBeLessThan(80);
  });

  test('ürün detayından geri dönüşte sayfa en üstte', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const productLink = page.locator('main a[href*="/tr/urunler/"]').last();
    await productLink.scrollIntoViewIfNeeded();
    const href = await productLink.getAttribute('href');
    if (!href) test.skip(true, 'Ürün bağlantısı yok');

    await productLink.click();
    await page.waitForURL(/\/tr\/urunler\/.+/);
    await page.goBack();
    await page.waitForURL(/\/tr\/urunler(\?|$)/);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 8_000 })
      .toBeLessThan(80);
  });

  test('WhatsApp mesajı firma adı içermez', async ({ page }) => {
    // FAB, çerez kararı verilene kadar gizlenir; testte doğrudan onay ver.
    await page.addInitScript(() => {
      try {
        localStorage.setItem('bozkir:consent', 'granted');
      } catch {
        // yok say
      }
    });
    await gotoWithRetry(page, '/tr');
    const fab = page.locator('[data-whatsapp-fab]').first();
    await expect(fab).toBeVisible();
    const href = await fab.getAttribute('href');
    if (!href) test.skip(true, 'WhatsApp bağlantısı yok');

    const text = new URL(href!).searchParams.get('text') ?? '';
    expect(text).not.toContain('Bozkır Ağaç Ürünleri');
    expect(text).not.toContain('Bozkır Wood Products');
    expect(text).toContain('ürünleriniz');
  });
});
