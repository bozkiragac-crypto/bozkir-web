/**
 * Admin yolu için edge kararı.
 *
 * İmzalı oturum çerezi DB'deki kullanıcıyla eşleşmeyebilir (şifre sıfırlama,
 * pasifleştirme, sessionVersion artışı). Bu yüzden edge'de yalnızca "çerez var mı"
 * bilgisine dayanarak `/admin/login` → `/admin` yönlendirmesi yapılmaz; aksi halde
 * layout DB doğrulamasında başarısız olup `/admin/login`e geri gönderir ve
 * sonsuz yönlendirme döngüsü oluşur. Giriş sayfası her zaman açılabilir kalır.
 */
export type AdminGateDecision = 'allow' | 'redirect-login';

export function decideAdminGate(pathname: string, signedIn: boolean): AdminGateDecision {
  const isLogin = pathname === '/admin/login';
  if (isLogin) return 'allow';
  if (signedIn) return 'allow';
  return 'redirect-login';
}
