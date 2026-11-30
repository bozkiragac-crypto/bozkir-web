import { test, expect, gotoWithRetry, requestGetWithRetry } from './fixtures';

// Lenis/GSAP kaynaklı scroll sürtünmesini elemek için hareket azaltma açık.
test.use({ reducedMotion: 'reduce' });

test.describe('İyileştirmeler: sıralama, boş durum, güvenlik başlıkları', () => {
  test('ürünler: sıralama seçici URL günceller ve sonuç döner', async ({ page, isMobile }) => {
    await gotoWithRetry(page, '/tr/urunler');
    if (isMobile) {
      await page.locator('button[aria-controls="product-filter-sheet"]').click();
    }
    const sort = page.getByRole('button', { name: 'Sırala', exact: true });
    await expect(sort).toBeVisible();
    await sort.click();
    await page.getByRole('option', { name: 'Sırala: İsim (A → Z)' }).click();
    await expect(page).toHaveURL(/sirala=name-asc/);
    await expect(page.locator('a[href*="/tr/urunler/"]').first()).toBeVisible();
  });

  test('ürünler: filtre değişince sayfalama sıfırlanır', async ({ page, isMobile }) => {
    await gotoWithRetry(page, '/tr/urunler?q=lak&sayfa=2');
    if (isMobile) {
      await page.locator('button[aria-controls="product-filter-sheet"]').click();
    }
    const category = page.getByRole('button', { name: 'Kategori', exact: true });
    await expect(category).toBeVisible();
    await category.click();
    await page
      .getByRole('listbox', { name: 'Kategori', exact: true })
      .getByRole('option')
      .nth(1)
      .click();
    await expect(page).toHaveURL(/kategori=/, { timeout: 15_000 });
    await expect(page).not.toHaveURL(/sayfa=/);
  });

  test('ürünler: eşleşmeyen aramada boş durum ve temizle CTA görünür', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler?q=zzzzqqqxyz');
    // Sorgu varken başlık, sorguyu içeren varyantı kullanır:
    // `"{query}" için sonuç bulunamadı.`
    await expect(page.getByRole('heading', { name: /için sonuç bulunamadı/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Filtreleri temizle' })).toBeVisible();
  });

  test('API: KVKK onayı olmadan teklif reddedilir', async ({ request }) => {
    const res = await request.post('/api/teklif', {
      multipart: {
        fullName: 'E2E Test',
        phone: '05359998877',
        email: 'e2e@example.com',
        consent: 'false',
        website: '',
      },
    });
    // 429: aynı IP için hız sınırı dolmuş olabilir (o da geçerli bir korumadır).
    expect([422, 429]).toContain(res.status());
  });

  test('güvenlik başlıkları: CSP + HSTS gönderilir', async ({ request }) => {
    const res = await requestGetWithRetry(request, '/tr');
    expect(res.status()).toBeLessThan(400);
    expect(res.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers()['strict-transport-security']).toContain('max-age=');
  });

  test('admin yanıtları tarayıcıya public cache header göndermez', async ({ request }) => {
    // Yönlendirmeyi izleme: kural `/` location'ındaki yanıt başlığını ölçer.
    const res = await request.get('/admin/kampanyalar', { maxRedirects: 0 });
    expect([200, 307, 308]).toContain(res.status());
    expect(res.headers()['cache-control']).toContain('no-store');
  });

  test('medya varlıkları uzun cache ve güvenlik başlıkları taşır', async ({ request }) => {
    const res = await requestGetWithRetry(request, '/media/olmayan-dosya.webp');
    expect(res.headers()['cache-control']).toContain('max-age=31536000');
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
  });

  test('iletişim haritaları iki farklı konumu (iş yeri + depo) gösterir', async ({ page }) => {
    await gotoWithRetry(page, '/tr/iletisim');
    // Mobil sekmeli harita (lg:hidden) DOM'da da bulunur; görünür olanı doğrula.
    const maps = page.locator('iframe[src*="google.com/maps"]');
    await expect(page.locator('iframe[src*="google.com/maps"]:visible').first()).toBeVisible();
    const sources = await maps.evaluateAll((els) => els.map((e) => (e as HTMLIFrameElement).src));
    expect(sources.length).toBeGreaterThanOrEqual(2);
    const joined = sources.join(' ');
    expect(joined).toContain('36.238639%2C36.176806'); // iş yeri
    expect(joined).toContain('36.250556%2C36.181472'); // depo
    await expect(page.getByText('36.238639,36.176806')).toBeVisible();
    await expect(page.getByText('36.250556,36.181472')).toBeVisible();
  });

  test('footer çalışma saatlerini gösterir', async ({ page, isMobile }) => {
    await gotoWithRetry(page, '/tr');
    const hours = page
      .locator('footer')
      .getByText(/Pazartesi.{0,6}Cuma/)
      .first();
    // Mobilde footer bölümleri katlanmış olabilir; DOM'da bulunması yeterli.
    if (isMobile) await expect(hours).toBeAttached();
    else await expect(hours).toBeVisible();
  });

  test('kategori sayfasında sıralama seçici çalışır', async ({ page }) => {
    await gotoWithRetry(page, '/tr/kategoriler/mdflam');
    const sort = page.getByRole('button', { name: 'Sırala', exact: true });
    await expect(sort).toBeVisible();
    await sort.click();
    await page.getByRole('option', { name: 'Sırala: İsim (A → Z)' }).click();
    await expect(page).toHaveURL(/sirala=name-asc/);
  });

  test('ürün galerisinde büyütme lightbox açılıp Escape ile kapanır', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const product = page.locator('main a[href*="/tr/urunler/"]').first();
    await product.waitFor({ state: 'visible' });
    const href = (await product.getAttribute('href')) ?? '';
    await gotoWithRetry(page, href);
    const expand = page.getByRole('button', { name: 'Görseli büyüt' }).first();
    await expect(expand).toBeVisible({ timeout: 15_000 });
    // Scroll/animasyon sürtünmesini elemek için doğrudan DOM tıklaması.
    await expand.evaluate((el) => (el as HTMLButtonElement).click());
    const dialog = page.locator('[role="dialog"][data-lenis-prevent]');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('favoriye ekleyince toast görünür', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const heart = page.locator('main button[aria-pressed]').first();
    await heart.waitFor({ state: 'visible' });
    // Mobilde animasyon/scroll sırasında tıklama kaçabilir; durum değişene kadar dene.
    for (let i = 0; i < 3; i++) {
      await heart.click({ force: i > 0 });
      if ((await heart.getAttribute('aria-pressed')) === 'true') break;
      await page.waitForTimeout(400);
    }
    await expect(heart).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await expect(
      page.getByRole('status').getByText(/Favorilere eklendi|Favorilerden çıkarıldı/),
    ).toBeVisible();
  });
});

test.describe('Mobil menü erişilebilirliği', () => {
  test.skip(({ isMobile }) => !isMobile, 'Yalnızca mobil projede çalışır');

  test('Escape mobil menüyü kapatır', async ({ page }) => {
    await gotoWithRetry(page, '/tr');
    const toggle = page.getByRole('button', { name: 'Menüyü aç' });
    await toggle.waitFor({ state: 'visible' });
    for (let i = 0; i < 3; i++) {
      await toggle.click({ force: i > 0 });
      if ((await toggle.getAttribute('aria-expanded')) === 'true') break;
      await page.waitForTimeout(400);
    }
    const dialog = page.locator('#mobile-menu');
    await expect(dialog).toHaveAttribute('aria-hidden', 'false', { timeout: 10_000 });
    await page.keyboard.press('Escape');
    // Kapanınca opacity 0'a döner (görünürlük testi yerine aria-hidden kontrol edilir).
    await expect(dialog).toHaveAttribute('aria-hidden', 'true');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
