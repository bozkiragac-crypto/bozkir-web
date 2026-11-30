import { test, expect, gotoWithRetry } from './fixtures';

test.describe('Ürünler ve katalog', () => {
  test('ürün listesi yüklenir ve kartlar görünür', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    // En az bir ürün linki
    await expect(page.locator('a[href*="/tr/urunler/"]').first()).toBeVisible();
  });

  test('arama filtresi sonuç getirir', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const search = page.getByPlaceholder(/Model, kod veya renk ara/i);
    await search.waitFor({ state: 'visible' });
    for (let i = 0; i < 3; i++) {
      await search.click();
      await search.fill('lak');
      await search.press('Enter');
      try {
        await page.waitForURL(/q=lak/, { timeout: 8_000 });
        break;
      } catch {
        // tekrar dene (mobil yeniden render yarışı)
      }
    }
    await expect(page).toHaveURL(/q=lak/, { timeout: 15_000 });
    // Form gönderimindeki nginx 503 yanıtına karşı son URL'i sağlıklı yükle.
    await gotoWithRetry(page, page.url());
    await expect(page.locator('a[href*="/tr/urunler/"]').first()).toBeVisible();
  });

  test("renk filtresi aşağı açılır ve seçim URL'e yansır", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoWithRetry(page, '/tr/urunler');

    const trigger = page.getByRole('button', { name: 'Renkler' });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const panel = page.getByRole('listbox', { name: 'Renkler' });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('6px');
    const triggerBox = await trigger.boundingBox();
    const panelBox = await panel.boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.y).toBeGreaterThan(triggerBox!.y + triggerBox!.height);

    const option = panel.getByRole('option').nth(1);
    const label = (await option.textContent())?.trim() ?? '';
    expect(label).not.toBe('');
    await option.click();

    await expect(page).toHaveURL(/renk=/);
    const colorName = label.replace(/^Renkler:\s*/, '');
    const removeChip = page.getByRole('button', { name: `Filtreyi kaldır: ${colorName}` });
    await expect(removeChip).toBeVisible();
    await removeChip.click();
    await expect(page).not.toHaveURL(/renk=/);
  });

  test('renk listesi tekerlekle kendi içinde kaydırılır, sayfayı kaydırmaz', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoWithRetry(page, '/tr/urunler');
    await page.getByRole('button', { name: 'Renkler' }).click();
    const panel = page.getByRole('listbox', { name: 'Renkler' });
    await expect(panel).toBeVisible();

    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 40);
    await page.waitForTimeout(300);

    const panelScroll = () => panel.evaluate((el) => el.scrollTop);
    const pageScroll = () => page.evaluate(() => window.scrollY);
    const beforePage = await pageScroll();
    expect(await panelScroll()).toBe(0);

    await page.mouse.wheel(0, 300);
    await expect.poll(panelScroll).toBeGreaterThan(0);
    expect(Math.abs((await pageScroll()) - beforePage)).toBeLessThan(4);
  });

  test('filtreler masaüstü ve mobilde aynı görünümlü tek satır pill’lerdir', async ({
    page,
    isMobile,
  }) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
    await gotoWithRetry(page, '/tr/urunler');
    if (isMobile) await page.getByRole('button', { name: /Filtre/ }).click();

    const expected: [string, string][] = [
      ['Kategori', 'Kategori: Tümü'],
      ['Yüzey', 'Yüzey: Tümü'],
      ['Kalınlık', 'Kalınlık: Tümü'],
      ['Sırala', 'Sırala: En yeni'],
      ['Renkler', 'Renkler: Tümü'],
    ];
    for (const [label, text] of expected) {
      const control = page.getByRole('button', { name: label, exact: true });
      if ((await control.count()) === 0) continue;
      await expect(control).toBeVisible();
      expect((await control.textContent())?.trim()).toBe(text);
      expect(await control.evaluate((el) => el.getBoundingClientRect().height)).toBe(44);
      expect(
        await control.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius)),
      ).toBeGreaterThan(20);
    }

    expect(
      await page.getByRole('button', { name: 'Kategori', exact: true }).count(),
    ).toBeGreaterThan(0);
    expect(await page.getByRole('button', { name: 'Sırala', exact: true }).count()).toBeGreaterThan(
      0,
    );
    const color = page.getByRole('button', { name: 'Renkler', exact: true });
    expect(await color.locator('span[style*="background-color"]').count()).toBe(0);
    expect(await page.getByRole('group', { name: 'Renkler' }).count()).toBe(0);
  });

  test('tüm filtre panellerinin köşesi 6px’dir', async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
    await gotoWithRetry(page, '/tr/urunler');
    if (isMobile) await page.getByRole('button', { name: /Filtre/ }).click();

    let checked = 0;
    for (const label of ['Kategori', 'Yüzey', 'Kalınlık', 'Sırala', 'Renkler']) {
      const trigger = page.getByRole('button', { name: label, exact: true });
      if ((await trigger.count()) === 0) continue;
      checked += 1;
      await expect(trigger).toBeVisible();
      await trigger.click();
      const panel = page.getByRole('listbox', { name: label, exact: true });
      await expect(panel).toBeVisible();
      expect(await panel.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('6px');
      await trigger.click();
      await expect(panel).toBeHidden();
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });

  test('mobilde renk filtresi aynı pill’den seçilir', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Yalnızca mobil projede çalışır');
    await gotoWithRetry(page, '/tr/urunler');
    await page.getByRole('button', { name: /Filtre/ }).click();

    await page.getByRole('button', { name: 'Renkler' }).click();
    const panel = page.getByRole('listbox', { name: 'Renkler' });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('6px');
    await panel.getByRole('option').nth(1).click();
    await expect(page).toHaveURL(/renk=/);
  });

  test('ürün detay sayfası ve teklif CTA', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');
    const firstProduct = page.locator('main a[href*="/tr/urunler/"]').first();
    await firstProduct.waitFor({ state: 'visible' });
    const href = (await firstProduct.getAttribute('href')) ?? '';
    await gotoWithRetry(page, href);
    await expect(page).toHaveURL(/\/tr\/urunler\/.+/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('a[href*="teklif-al?urun="]').first()).toBeVisible();
  });

  test('kategori sayfası ürün gösterir', async ({ page }) => {
    const res = await gotoWithRetry(page, '/tr/kategoriler/mdflam');
    expect(res?.status()).toBeLessThan(400);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('a[href*="/tr/urunler/"]').first()).toBeVisible();
  });

  test('API: ürünler dile göre döner', async ({ request }) => {
    const res = await request.get('/api/products?limit=2&locale=en');
    expect(res.ok()).toBeTruthy();
    const json = await res.json();
    expect(Array.isArray(json.items)).toBeTruthy();
    expect(json.items.length).toBeLessThanOrEqual(2);
  });

  test('API: geçersiz limit 400 döner', async ({ request }) => {
    const res = await request.get('/api/products?limit=999');
    expect(res.status()).toBe(400);
  });
});

/**
 * `products.code` bir seri/malzeme kodu olduğu için tekil değildir
 * (örn. `PVC KENAR` kategorisindeki 105 ürünün kodu `PVC`).
 *
 * Bu testler iki davranışı güvenceye alır:
 *  1) Seri kodlu mevcut ürün admin'den düzenlenebilir (regresyon: önceden
 *     "bu ürün kodu zaten kullanılıyor" hatasıyla kaydedilemiyordu).
 *  2) Aynı kategori + kod + ad ile ikinci kayıt açılamaz (kazara çift kayıt).
 */
test.describe('Admin: ürün kodu (seri kodu) davranışı', () => {
  test.describe.configure({ mode: 'serial' });

  test('seri kodu paylaşan mevcut ürün düzenlenebilir', async ({ adminPage }) => {
    // "PVC" kodlu ürünlere git (liste araması hem ad hem kod alanında arar).
    await adminPage.goto('/admin/urunler?q=PVC', { waitUntil: 'domcontentloaded' });
    const editLink = adminPage.getByRole('link', { name: 'Düzenle' }).first();
    await expect(editLink).toBeVisible({ timeout: 15_000 });
    await editLink.click();
    await adminPage.waitForURL(/\/admin\/urunler\/[^/]+$/, {
      timeout: 30_000,
      waitUntil: 'domcontentloaded',
    });

    await expect(adminPage.getByRole('heading', { name: 'Ürünü Düzenle' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(adminPage.getByLabel('Ürün Kodu *')).toHaveValue('PVC');

    // Hiçbir alanı değiştirmeden kaydet: seri kodu çakışması hatası vermemeli.
    await adminPage.getByRole('button', { name: 'Kaydet', exact: true }).click();

    await expect(adminPage.getByText('Bu ürün kodu zaten kullanılıyor')).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(adminPage).toHaveURL(/\/admin\/urunler$/, { timeout: 30_000 });
  });

  test('aynı kategori + kod + ad ile ikinci kayıt açılamaz', async ({ adminPage }) => {
    // Var olan bir ürünün kategori/kod/ad üçlüsünü oku.
    await adminPage.goto('/admin/urunler?q=PVC', { waitUntil: 'domcontentloaded' });
    const editLink2 = adminPage.getByRole('link', { name: 'Düzenle' }).first();
    await expect(editLink2).toBeVisible({ timeout: 15_000 });
    await editLink2.click();
    await adminPage.waitForURL(/\/admin\/urunler\/[^/]+$/, {
      timeout: 30_000,
      waitUntil: 'domcontentloaded',
    });
    await expect(adminPage.getByRole('heading', { name: 'Ürünü Düzenle' })).toBeVisible({
      timeout: 15_000,
    });

    const code = await adminPage.getByLabel('Ürün Kodu *').inputValue();
    const name = await adminPage.getByLabel('Ürün Adı *').inputValue();
    const cat = await adminPage.getByLabel('Kategori *').inputValue();

    // Aynı üçlüyle yeni kayıt açmayı dene → reddedilmeli (veri oluşmaz).
    await adminPage.goto('/admin/urunler/yeni', { waitUntil: 'domcontentloaded' });
    await adminPage.getByLabel('Ürün Adı *').fill(name);
    await adminPage.getByLabel('Ürün Kodu *').fill(code);
    await adminPage.getByLabel('Kategori *').fill(cat);
    await adminPage.getByRole('button', { name: 'Kaydet', exact: true }).click();

    await expect(adminPage.getByText('aynı kod ve adla bir ürün zaten var')).toBeVisible({
      timeout: 15_000,
    });
    await expect(adminPage).toHaveURL(/\/admin\/urunler\/yeni$/, { timeout: 30_000 });
  });
});
