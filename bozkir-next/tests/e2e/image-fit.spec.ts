import { test, expect, gotoWithRetry } from './fixtures';

/**
 * Katalog görselleri tedarikçiden farklı oranlarda geliyor. Kutu içi
 * çerçevelerde `cover` görselin kenarlarını kırpıyor; bu testler kırpma
 * yerine `contain` ile tam görünürlüğü garanti eder.
 */
test.describe('Görsel sığdırma (kırpma yok)', () => {
  test('ürün kartı görseli kırpılmadan sığar', async ({ page }) => {
    await gotoWithRetry(page, '/tr/urunler');

    const image = page.locator('[data-product-card] img').first();
    await expect(image).toBeVisible();
    await expect(image).toHaveCSS('object-fit', 'contain');
  });

  test('kategori vitrini görseli kırpılmadan sığar', async ({ page }) => {
    await gotoWithRetry(page, '/tr/kategoriler');

    const image = page.locator('[data-testid="category-strip"] img').first();
    await expect(image).toBeVisible();
    await expect(image).toHaveCSS('object-fit', 'contain');
  });

  test('malzeme hikâyesi panel görseli kırpılmadan sığar', async ({ page }) => {
    await gotoWithRetry(page, '/tr');

    // Panel mobilde gizli ama SSR'de mevcut; object-fit değeri her projede aynı.
    const image = page.locator('[data-testid="story-slide"] img').first();
    await expect(image).toHaveCount(1);
    await expect(image).toHaveCSS('object-fit', 'contain');
  });

  test('katalog kapağı kırpılmadan sığar', async ({ page }) => {
    await gotoWithRetry(page, '/tr');

    const image = page.locator('[data-single-catalog] img').first();
    await expect(image).toBeVisible();
    await expect(image).toHaveCSS('object-fit', 'contain');
  });

  test('lak panel görseli panelde ve vitrinde aynı', async ({ page }) => {
    await gotoWithRetry(page, '/tr');

    const storyImage = page.locator('[data-testid="story-slide"] img[alt="Lak Panel"]');
    await expect(storyImage).toHaveCount(1);
    await expect(storyImage).toHaveCSS('object-fit', 'contain');
    const storySrc = decodeURIComponent((await storyImage.getAttribute('src')) ?? '');
    expect(storySrc).toContain('/images/gallery/SGL_859.webp');

    const tile = page.locator('#vitrin li').filter({ hasText: 'Hazar' }).first();
    const tileImage = tile.locator('img');
    await expect(tileImage).toHaveCount(1);
    const tileSrc = decodeURIComponent((await tileImage.getAttribute('src')) ?? '');
    expect(tileSrc).toContain('/images/gallery/SGL_859.webp');

    const tileFrame = tile.locator('button > div').first();
    const box = await tileFrame.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box!.width - box!.height)).toBeLessThan(2);
  });

  test('ana sayfa ürün ve vitrin çerçeveleri kare görünür', async ({ page }) => {
    await gotoWithRetry(page, '/tr');

    const card = page.locator('#urunler [data-product-card] a > div').first();
    await expect(card).toBeVisible();
    const cardBox = await card.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(Math.abs(cardBox!.width - cardBox!.height)).toBeLessThan(2);

    const tile = page.locator('#vitrin li > button > div').first();
    await expect(tile).toBeVisible();
    const tileBox = await tile.boundingBox();
    expect(tileBox).not.toBeNull();
    expect(Math.abs(tileBox!.width - tileBox!.height)).toBeLessThan(2);
  });
});
