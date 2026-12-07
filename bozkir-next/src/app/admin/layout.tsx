import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import '../globals.css';
import { getSession } from '@/lib/auth/session';
import { getCurrentAdmin } from '@/lib/admin/guard';
import { fontVariables } from '@/lib/fonts';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminTabGuard } from '@/components/admin/AdminTabGuard';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { themeScript } from '@/components/layout/DocumentAssets';
import { DictionaryProvider } from '@/i18n/DictionaryProvider';
import { getDictionary } from '@/i18n/dictionaries';
import { ForcePasswordChange } from '@/components/admin/ForcePasswordChange';

export const metadata: Metadata = {
  title: 'Yönetim Paneli | Bozkır Ağaç Ürünleri',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

/** Yönetim paneli kök layout'ı (site dili yalnızca Türkçedir). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  // İmzalı token geçerli olsa bile kullanıcı pasifleştirilmiş/silinmiş/sürümü eski olabilir.
  const requestHeaders = await headers();
  const pathname = requestHeaders.get('x-pathname') ?? '';
  const isLogin = pathname === '/admin/login';
  // Giriş server action'ı yanıtı yeniden render edilirken de bu layout çalışır.
  // O anda `redirect('/admin')` fırlatmak, istemcide action redirect'i ile
  // giriş sonrası tam gezinmeyi yarıştırıp bitmeyen `/admin?_rsc`
  // navigasyon döngüsüne yol açar. Gezinmeyi istemci tamamlar.
  const isServerAction = Boolean(requestHeaders.get('next-action'));
  const admin = session?.admin && !(isLogin && isServerAction) ? await getCurrentAdmin() : null;
  // Bayat imzalı çerezde login → admin → login döngüsü kurma: login her zaman açılır.
  if (!isLogin && session?.admin && !admin) {
    redirect('/admin/login');
  }
  // DB-doğrulanmış oturumla giriş sayfasına gelinirse panele dön.
  if (isLogin && admin) {
    redirect('/admin');
  }
  return (
    <html lang="tr" dir="ltr" className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">
        <DictionaryProvider locale="tr" dictionary={getDictionary('tr')}>
          <ToastProvider>
            {/* Giriş sayfası: kabuk olmadan gösterilir. */}
            {admin ? (
              admin.mustChangePassword ? (
                <ForcePasswordChange username={admin.username ?? admin.email ?? 'Yönetici'} />
              ) : (
                <AdminShell
                  username={admin.username ?? admin.email ?? admin.name ?? 'Yönetici'}
                  role={admin.role}
                >
                  <AdminTabGuard />
                  {children}
                </AdminShell>
              )
            ) : (
              <div className="min-h-svh bg-background">{children}</div>
            )}
          </ToastProvider>
        </DictionaryProvider>
      </body>
    </html>
  );
}
