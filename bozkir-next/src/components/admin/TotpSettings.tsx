'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { startTotpSetup, enableTotp, disableTotp } from '@/lib/admin/safe-actions';
import { TotpQr } from '@/components/admin/TotpQr';

/** Yönetici hesabı için iki adımlı doğrulama (TOTP) yönetimi. */
export function TotpSettings({ enabled }: { enabled: boolean }) {
  const [isOn, setIsOn] = useState(enabled);
  const [secret, setSecret] = useState('');
  const [uri, setUri] = useState('');
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const disableRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (secret) codeRef.current?.focus();
  }, [secret]);

  function cleanCode(value: string) {
    return value.replace(/\D/g, '').slice(0, 6);
  }

  async function begin() {
    setBusy(true);
    setMsg(null);
    setCopied(false);
    try {
      const res = await startTotpSetup();
      if (res.ok && res.secret && res.uri) {
        setSecret(res.secret);
        setUri(res.uri);
        setCode('');
      } else {
        setMsg({ ok: false, text: res.error ?? 'Kurulum başlatılamadı.' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMsg({ ok: false, text: 'Anahtar kopyalanamadı. Elle seçip kopyalayın.' });
    }
  }

  async function confirmEnable() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await enableTotp(secret, code);
      if (res.ok) {
        setIsOn(true);
        setSecret('');
        setUri('');
        setCode('');
        setMsg({ ok: true, text: '2FA etkinleştirildi. Girişlerde doğrulama kodu istenecek.' });
      } else {
        setMsg({ ok: false, text: res.error ?? 'Doğrulanamadı.' });
        setCode('');
        codeRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await disableTotp(disableCode);
      if (res.ok) {
        setIsOn(false);
        setDisableCode('');
        setMsg({ ok: true, text: '2FA kapatıldı.' });
      } else {
        setMsg({ ok: false, text: res.error ?? 'Doğrulanamadı.' });
        setDisableCode('');
        disableRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  const field =
    'h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground outline-none transition-colors focus:border-foreground';

  return (
    <div className="rounded-xl border border-border bg-surface p-6">
      <div className="flex items-center gap-3">
        {isOn ? (
          <ShieldCheck className="h-5 w-5 text-green-600" aria-hidden />
        ) : (
          <ShieldOff className="h-5 w-5 text-muted-strong" aria-hidden />
        )}
        <p className="font-medium text-foreground">İki Adımlı Doğrulama (2FA)</p>
        <span
          className={
            isOn
              ? 'ml-auto rounded-full bg-surface-2 px-2.5 py-1 text-xs text-success'
              : 'ml-auto rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted-strong'
          }
        >
          {isOn ? 'Etkin' : 'Kapalı'}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-strong">
        Authenticator uygulamanızla (Google Authenticator, Authy, Microsoft Authenticator) girişte 6
        haneli kod istenir.
      </p>

      {!isOn && !secret && (
        <button
          type="button"
          onClick={begin}
          disabled={busy}
          className="mt-4 inline-flex h-11 items-center rounded-full bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? 'Başlatılıyor...' : 'Kurulumu Başlat'}
        </button>
      )}

      {!isOn && secret && (
        <div className="mt-5 grid gap-4">
          <div className="rounded-lg border border-border bg-background p-4">
            <p className="text-sm font-medium text-foreground">1. QR kodu tarayın</p>
            <p className="mt-1 text-xs text-muted-strong">
              Authenticator uygulamanızla QR kodu okutun. Tarayamazsanız aşağıdaki anahtarı manuel
              ekleyin.
            </p>
            <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start">
              <TotpQr value={uri} size={176} />
              <div className="min-w-0 flex-1">
                <p className="text-xs uppercase tracking-[0.14em] text-muted">Manuel anahtar</p>
                <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2">
                  <code className="min-w-0 flex-1 break-all text-xs text-foreground numerals">
                    {secret}
                  </code>
                  <button
                    type="button"
                    onClick={copySecret}
                    aria-label="Anahtarı kopyala"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-strong transition-colors hover:bg-surface-2 hover:text-foreground"
                  >
                    <Copy className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted-strong" aria-live="polite">
                  {copied ? 'Anahtar kopyalandı.' : 'Kopyala butonuyla anahtarı panoya alın.'}
                </p>
                <details className="mt-3 text-xs text-muted">
                  <summary className="cursor-pointer text-muted-strong hover:text-foreground">
                    otpauth bağlantısını göster
                  </summary>
                  <code className="mt-2 block break-all rounded-md border border-border bg-surface p-2 text-[11px] text-foreground">
                    {uri}
                  </code>
                </details>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background p-4">
            <p className="text-sm font-medium text-foreground">2. Kodu doğrulayın</p>
            <p className="mt-1 text-xs text-muted-strong">
              Uygulamanın ürettiği 6 haneli kodu girin. Kod doğrulanınca 2FA açılır.
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:max-w-xs">
              <input
                ref={codeRef}
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                placeholder="6 haneli kod"
                aria-label="2FA doğrulama kodu"
                className={`${field} numerals`}
              />
              <button
                type="button"
                onClick={confirmEnable}
                disabled={busy || code.length !== 6}
                className="inline-flex h-11 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Doğrulanıyor...' : 'Doğrula ve Etkinleştir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isOn && (
        <div className="mt-4 grid gap-3 sm:max-w-xs">
          <p className="text-xs text-muted-strong">
            Kapatmak için authenticator uygulamasındaki mevcut 6 haneli kodu girin.
          </p>
          <input
            ref={disableRef}
            value={disableCode}
            onChange={(e) => setDisableCode(cleanCode(e.target.value))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="6 haneli kod"
            aria-label="2FA kapatma kodu"
            className={`${field} numerals`}
          />
          <button
            type="button"
            onClick={turnOff}
            disabled={busy || disableCode.length !== 6}
            className="inline-flex h-11 w-fit items-center rounded-full border border-border px-5 text-sm font-medium text-foreground transition-colors hover:bg-surface-2 disabled:opacity-50"
          >
            {busy ? 'Kapatılıyor...' : "2FA'yı Kapat"}
          </button>
        </div>
      )}

      {msg && (
        <p
          className={msg.ok ? 'mt-4 text-sm text-success' : 'mt-4 text-sm text-danger'}
          role={msg.ok ? 'status' : 'alert'}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
