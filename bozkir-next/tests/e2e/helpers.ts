import type { Page } from '@playwright/test';

/**
 * Hedef öğenin React tarafından hidrasyonunun tamamlanmasını bekler.
 *
 * Sunucudan gelen HTML, `domcontentloaded` anında etkileşimli görünse de
 * client bileşenleri henüz bağlanmamış olabilir:
 * - Kontrollü input'lar ilk client render'ında state'ten yeniden yazılır.
 * - Butonlar hidrasyon öncesi tıklamayı yutabilir.
 * Bu yüzden etkileşimden önce ilgili DOM düğümünde React fiber işareti aranır.
 */
export async function waitForHydration(
  page: Page,
  selector = 'form',
  timeout = 20_000,
): Promise<void> {
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      return Object.keys(el).some(
        (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactProps$'),
      );
    },
    selector,
    { timeout },
  );
}
