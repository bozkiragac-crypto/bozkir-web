'use client';

import { useEffect, useRef, useState } from 'react';
import { signIn } from '@/app/admin/actions';
import { selfResetPassword } from '@/lib/admin/safe-actions';
import { ADMIN_SEEN_KEY, ADMIN_TAB_KEY } from '@/lib/admin/session-keys';
import { BrandLogo } from '@/components/ui/BrandLogo';

type Mode = 'login' | 'reset';

export function LoginForm({ logoUrl }: { logoUrl?: string }) {
  const [mode, setMode] = useState<Mode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const totpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (needsTotp) totpRef.current?.focus();
  }, [needsTotp]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    if (mode === 'reset') {
      if (newPassword.length < 8) {
        setLoading(false);
        setError('Yeni şifre en az 8 karakter olmalı.');
        return;
      }
      if (newPassword !== newPassword2) {
        setLoading(false);
        setError('Yeni şifreler eşleşmiyor.');
        return;
      }
      const res = await selfResetPassword({
        identifier: identifier.trim(),
        code: resetCode.trim(),
        newPassword,
      });
      setLoading(false);
      if (!res.ok) {
        setError(res.error ?? 'Şifre sıfırlanamadı.');
        return;
      }
      setMode('login');
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setNewPassword2('');
      setNeedsTotp(false);
      setTotp('');
      setSuccess(
        'Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz. Güvenlik için 2FA kapatıldıysa Hesabım bölümünden yeniden kurun.',
      );
      return;
    }

    const res = await signIn(identifier.trim(), password, needsTotp ? totp.trim() : undefined);
    setLoading(false);
    if (res.requiresTotp) {
      setNeedsTotp(true);
      if (!res.ok) setError(res.error ?? null);
      return;
    }
    if (!res.ok) {
      setError(res.error ?? 'Giriş yapılamadı.');
      return;
    }
    try {
      sessionStorage.setItem(ADMIN_TAB_KEY, '1');
      localStorage.setItem(ADMIN_SEEN_KEY, String(Date.now()));
    } catch {
      // Depolama erişilemezse geç (gizli sekme vb.).
    }
    // Giriş sayfası ile panel aynı layout segmentini paylaşır; istemci geçişinde
    // layout yeniden çalışmadığı için panel kabuğu mount olmaz. Tam gezinme,
    // oturumlu /admin isteğini sunucudan geçirip doğru kabuğu kurar.
    window.location.assign('/admin');
  }

  const field =
    'h-12 w-full rounded-md border border-border bg-surface px-4 text-sm outline-none transition-colors focus:border-foreground';

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="mb-2 flex justify-center">
        <BrandLogo className="h-12" src={logoUrl} />
      </div>

      <label className="grid gap-2">
        <span className="text-xs tracking-[0.14em] text-muted uppercase">Kullanıcı adı</span>
        <input
          type="text"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
          className={field}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>

      {mode === 'login' ? (
        <>
          <label className="grid gap-2">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">Şifre</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className={field}
              autoComplete="current-password"
            />
          </label>
          {needsTotp && (
            <label className="grid gap-2">
              <span className="text-xs tracking-[0.14em] text-muted uppercase">
                Doğrulama kodu (2FA)
              </span>
              <input
                ref={totpRef}
                type="text"
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                placeholder="6 haneli kod"
                className={`${field} numerals`}
              />
              <p className="text-xs text-muted-strong">
                Authenticator uygulamanızdaki 6 haneli kodu girin.
              </p>
            </label>
          )}
        </>
      ) : (
        <>
          <label className="grid gap-2">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">
              TOTP veya kurtarma kodu
            </span>
            <input
              type="text"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value)}
              required
              className={`${field} numerals`}
              autoComplete="one-time-code"
              placeholder="123456 veya XXXX-XXXX-XXXX"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">Yeni şifre</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              className={field}
              autoComplete="new-password"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">
              Yeni şifre (tekrar)
            </span>
            <input
              type="password"
              value={newPassword2}
              onChange={(e) => setNewPassword2(e.target.value)}
              required
              minLength={8}
              className={field}
              autoComplete="new-password"
            />
          </label>
        </>
      )}

      <button
        type="submit"
        disabled={loading}
        className="mt-2 inline-flex h-12 items-center justify-center rounded-full bg-foreground px-6 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {loading
          ? mode === 'reset'
            ? 'Şifre sıfırlanıyor...'
            : 'Giriş yapılıyor...'
          : mode === 'reset'
            ? 'Şifreyi Sıfırla'
            : needsTotp
              ? 'Kodu Doğrula'
              : 'Giriş Yap'}
      </button>

      <button
        type="button"
        onClick={() => {
          setMode((m) => (m === 'login' ? 'reset' : 'login'));
          setError(null);
          setSuccess(null);
          setNeedsTotp(false);
          setTotp('');
        }}
        className="text-sm text-muted-strong underline underline-offset-4 hover:text-foreground"
      >
        {mode === 'login' ? 'Şifremi unuttum' : 'Giriş ekranına dön'}
      </button>

      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="text-sm text-emerald-700" role="status">
          {success}
        </p>
      )}
    </form>
  );
}
