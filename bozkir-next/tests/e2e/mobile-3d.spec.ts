import { test, expect, gotoWithRetry } from './fixtures';

// Test, hangi Playwright projesinde koşarsa koşsun mobil cihazı taklit eder.
test.use({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
  serviceWorkers: 'block',
});

test('mobilde 3D bölümü önizleme olmadan satır içi açılır, sayfa kaydırması engellenmez', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await gotoWithRetry(page, '/tr');

  const panel = page.locator('[data-testid="panel-3d"]');
  await expect(panel).toBeAttached();
  await panel.scrollIntoViewIfNeeded();

  const viewer = panel.locator('[data-testid="panel-viewer"]');
  await expect(viewer).toBeVisible({ timeout: 60_000 });
  await expect(viewer.locator('canvas')).toBeVisible();

  // Statik önizleme görseli yerine 3D doğrudan görünür.
  await expect(panel.locator('img')).toHaveCount(0);

  // Tek parmakla sayfa kaydırması için dokunma yönü tarayıcıya bırakılmalı.
  await expect(viewer).toHaveCSS('touch-action', 'pan-y');
  await expect(viewer).not.toHaveAttribute('data-lenis-prevent');

  // Tam ekran özelliği küçük bir düğmeyle korunur.
  await expect(page.getByRole('button', { name: '3D olarak incele' })).toHaveCount(1);
});

test(`3D chunk yüklenirken mobilde statik görsel yerine nötr yer tutucu gösterilir`, async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Hydration tamamlanmadan kaydırırsak IntersectionObserver henüz bağlı olmaz.
  await page.goto('/tr', { waitUntil: 'networkidle' });

  // Ağı yavaşlatarak 3D chunk'ını bölüme gelindikten sonra da yüklenir tutarız.
  // Route ile gövde okumak kırılgan olduğu için CDP kullanılır.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 100,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 200 * 1024,
  });

  try {
    const panel = page.locator('[data-testid="panel-3d"]');
    await expect(panel).toBeAttached();
    await panel.scrollIntoViewIfNeeded();

    // Chunk hâlâ yüklenirken statik görsel değil nötr iskelet görünmeli.
    await expect(panel.locator('[data-testid="panel-skeleton"]')).toBeVisible({ timeout: 5000 });
    await expect(panel.locator('img')).toHaveCount(0);

    const viewer = panel.locator('[data-testid="panel-viewer"]');
    await expect(viewer).toBeVisible({ timeout: 60_000 });
    await expect(viewer.locator('canvas')).toBeVisible();
    await expect(panel.locator('img')).toHaveCount(0);
  } finally {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
});

test('mobilde malzeme kart akışı dikey iç kaydırma yapmaz', async ({ page }) => {
  await gotoWithRetry(page, '/tr');
  const scroller = page.locator('#malzeme .scrollbar-none').first();
  await expect(scroller).toBeVisible();
  const overflowY = await scroller.evaluate((el) => getComputedStyle(el).overflowY);
  expect(overflowY).toBe('hidden');
});

test('640-1023px aralığında 3D sayfa kaydırmasını engellemez', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 800, height: 900 });
  await gotoWithRetry(page, '/tr');

  const panel = page.locator('[data-testid="panel-3d"]');
  await panel.scrollIntoViewIfNeeded();
  const viewer = panel.locator('[data-testid="panel-viewer"]');
  await expect(viewer).toBeVisible({ timeout: 60_000 });
  await expect(viewer).toHaveCSS('touch-action', 'pan-y');
  await expect(viewer).not.toHaveAttribute('data-lenis-prevent');
});

test('tek parmak yatay sürükleme paneli döndürür', async ({ page }) => {
  test.setTimeout(90_000);
  // Otomatik dönüşü kapatmak için hareketi azalt; sahneyi başlat düğmesiyle aç.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoWithRetry(page, '/tr');

  const panel = page.locator('[data-testid="panel-3d"]');
  await panel.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: '3D görünümünü başlat' }).click();

  const viewer = panel.locator('[data-testid="panel-viewer"]');
  await expect(viewer).toBeVisible({ timeout: 60_000 });
  const canvas = viewer.locator('canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas ölçüsü alınamadı');

  // Ham sunta yüzeyinde renk geçişi yok; kareler yalnızca kamera değişince
  // farklılaşır. Melamin bitişindeki lerp yük altında yanlış pozitif verir.
  await page.getByRole('button', { name: 'Yüzey bitişi' }).click();
  await page.getByRole('option', { name: 'Sunta · Pürüzlü' }).click();
  await page.waitForTimeout(500);

  // WebGL default framebuffer'ı kareler arası okunamadığından composited
  // ekran görüntüsünü 64×64'e indirip ortalama piksel farkı karşılaştırılır.
  const capture = async () => (await canvas.screenshot()).toString('base64');
  const meanDiff = (a: string, b: string) =>
    page.evaluate(
      async ([first, second]) => {
        const load = (base64: string) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = `data:image/png;base64,${base64}`;
          });
        const [imgA, imgB] = await Promise.all([load(first), load(second)]);
        const size = 64;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d')!;
        const pixels = (img: HTMLImageElement) => {
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          return ctx.getImageData(0, 0, size, size).data;
        };
        const dataA = pixels(imgA);
        const dataB = pixels(imgB);
        let sum = 0;
        for (let i = 0; i < dataA.length; i += 4) {
          sum +=
            Math.abs(dataA[i]! - dataB[i]!) +
            Math.abs(dataA[i + 1]! - dataB[i + 1]!) +
            Math.abs(dataA[i + 2]! - dataB[i + 2]!);
        }
        return sum / (size * size * 3);
      },
      [a, b] as [string, string],
    );

  const before = await capture();
  const baseline = await capture();
  const idleDiff = await meanDiff(before, baseline);
  expect(idleDiff).toBeLessThan(2);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const point = (clientX: number, clientY: number, buttons: number) => ({
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    buttons,
  });

  await canvas.dispatchEvent('pointerdown', point(x, y, 1));
  await canvas.dispatchEvent('pointermove', point(x + 90, y, 1));
  await canvas.dispatchEvent('pointermove', point(x + 170, y, 1));
  await canvas.dispatchEvent('pointerup', point(x + 170, y, 0));
  await page.waitForTimeout(500);

  const after = await capture();
  const dragDiff = await meanDiff(before, after);
  expect(dragDiff).toBeGreaterThan(5);
});
