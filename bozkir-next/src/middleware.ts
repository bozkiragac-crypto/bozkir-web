import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_COOKIE, verifySessionToken } from '@/lib/auth/token';
import { decideAdminGate } from '@/lib/auth/admin-gate';
import { defaultLocale, isLocale, type Locale } from '@/i18n/config';

const LOCALE_COOKIE = 'bozkir_locale';

/** `Accept-Language` başlığından en iyi eşleşen dili seçer. */
function detectLocale(request: NextRequest): Locale {
  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(cookie)) return cookie;

  const header = request.headers.get('accept-language') ?? '';
  const ranked = header
    .split(',')
    .map((part) => {
      const [tag = '', q] = part.trim().split(';q=');
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);

  for (const { tag } of ranked) {
    const base = tag.split('-')[0];
    if (isLocale(base)) return base;
  }
  return defaultLocale;
}

/**
 * Bakım modu: `MAINTENANCE_MODE=1` önceliklidir. Aksi halde DB ayarı iç
 * `/api/maintenance-status` ucundan okunur. Edge'de Next Data Cache
 * desteklenmediğinden sonuç **modül-seviyesi TTL** ile önbelleğe alınır
 * (istek başına loopback fetch'i önler). Fetch başarısızsa son değere düşülür.
 */
let maintenanceCache: { value: boolean; ts: number } = { value: false, ts: 0 };

async function isMaintenanceEnabled(): Promise<boolean> {
  if (process.env.MAINTENANCE_MODE === '1') return true;
  const now = Date.now();
  if (now - maintenanceCache.ts < 60_000) return maintenanceCache.value;
  try {
    const base = process.env.INTERNAL_APP_URL || 'http://127.0.0.1:3000';
    const res = await fetch(new URL('/api/maintenance-status', base), {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return maintenanceCache.value;
    const data = (await res.json()) as { maintenance?: boolean };
    maintenanceCache = { value: !!data.maintenance, ts: now };
    return maintenanceCache.value;
  } catch {
    return maintenanceCache.value;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 0) Bakım modu: public trafik bakım sayfasına yönlendirilir.
  //    Sağlık ucu, medya, statik dosyalar ve admin hariç.
  const maintenance = await isMaintenanceEnabled();
  if (maintenance) {
    const excluded =
      pathname.startsWith('/api/') ||
      pathname.startsWith('/media/') ||
      pathname.startsWith('/admin') ||
      pathname.startsWith('/maintenance') ||
      pathname.startsWith('/_next') ||
      pathname.includes('.');
    if (!excluded) {
      return NextResponse.rewrite(new URL('/maintenance', request.url), { status: 503 });
    }
  }

  // 1) /admin/* koruması: imzalı oturum çerezi doğrulanır (edge'de DB sorgusu yok).
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const session = await verifySessionToken(request.cookies.get(AUTH_COOKIE)?.value);
    const authorized = !!session?.admin;

    // İmzalı çerez DB'de geçersiz olabilir; login → admin otomatik yönlendirmesi
    // yapılmaz, aksi halde layout ile birlikte sonsuz döngü oluşur.
    if (decideAdminGate(pathname, authorized) === 'redirect-login') {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
    // admin layout'ın oturum iptalini (DB: pasif/silinmiş kullanıcı) doğrulaması
    // ve giriş sayfasını ayırt etmesi için yolu başlığa yaz.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', pathname);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // 2) Dil yönlendirmesi: /x → /tr/x (dizinde geçerli dil yoksa).
  const first = pathname.split('/')[1];
  if (isLocale(first)) {
    // Server component'ler `getServerLocale()` ile okusun diye dil başlığa yazılır.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-locale', first);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const locale = detectLocale(request);
  const url = request.nextUrl.clone();
  url.pathname = pathname === '/' ? `/${locale}` : `/${locale}${pathname}`;
  const res = NextResponse.redirect(url);
  res.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  return res;
}

export const config = {
  matcher: ['/((?!_next|api|media|maintenance|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)'],
};
