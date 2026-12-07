import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Giriş server action'ı yanıtı yeniden çizilirken `/admin/login` layout'u da
 * çalışır. O sırada oturum çerezi yeni yazıldığı için `redirect('/admin')`
 * fırlatılırsa istemcide action redirect'i ile LoginForm'un `router.replace`
 * çağrısı yarışır ve `/admin?_rsc=...` navigasyon döngüsü oluşur.
 */
describe('admin layout yönlendirme güvenliği', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/app/admin/layout.tsx'), 'utf8');

  it('server action yanıtında admin oturumunu DB ile doğrulamaz', () => {
    expect(source).toMatch(/requestHeaders\.get\('next-action'\)/);
    expect(source).toMatch(/isLogin && isServerAction/);
  });

  it('bayat imzalı çerezde giriş sayfasını kapatmaz', () => {
    expect(source).toMatch(/!isLogin && session\?\.admin && !admin/);
  });

  it('giriş sonrası panel kabuğunun kurulması için tam gezinme kullanır', () => {
    const login = readFileSync(
      resolve(process.cwd(), 'src/components/admin/LoginForm.tsx'),
      'utf8',
    );
    expect(login).toMatch(/window\.location\.assign\('\/admin'\)/);
    expect(login).not.toMatch(/router\.replace\('\/admin'\)/);
  });
});
