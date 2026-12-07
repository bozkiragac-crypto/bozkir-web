'use client';

import { useState } from 'react';
import { Copy, Download, KeyRound, RefreshCw } from 'lucide-react';
import { generateOwnRecoveryCodes } from '@/lib/admin/safe-actions';

export function RecoveryCodesSettings({
  initialRemaining,
  generatedAt,
  totpEnabled,
}: {
  initialRemaining: number;
  generatedAt: string | null;
  totpEnabled: boolean;
}) {
  const [remaining, setRemaining] = useState(initialRemaining);
  const [generated, setGenerated] = useState(generatedAt);
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function onGenerate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await generateOwnRecoveryCodes({
      password,
      totpCode: totpEnabled ? totpCode : undefined,
    });
    setBusy(false);
    if (!res.ok || !res.codes) {
      setMsg({ ok: false, text: res.error ?? 'Kurtarma kodları üretilemedi.' });
      return;
    }
    setCodes(res.codes);
    setRemaining(res.codes.length);
    setGenerated(new Date().toISOString());
    setPassword('');
    setTotpCode('');
    setMsg({ ok: true, text: 'Kurtarma kodları üretildi. Bunları güvenli bir yere kaydedin.' });
  }

  function copyCodes() {
    if (!codes) return;
    void navigator.clipboard.writeText(codes.join('\n'));
    setMsg({ ok: true, text: 'Kodlar panoya kopyalandı.' });
  }

  function downloadCodes() {
    if (!codes) return;
    const blob = new Blob([codes.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bozkir-kurtarma-kodlari.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  const field =
    'h-11 w-full rounded-md border border-border bg-surface px-4 text-sm outline-none transition-colors focus:border-foreground';

  return (
    <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 text-muted-strong" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-medium">Kurtarma kodları</h2>
          <p className="mt-1 text-sm text-muted-strong">
            Authenticator erişiminizi kaybederseniz bu tek kullanımlık kodlarla şifrenizi
            sıfırlayabilirsiniz. Kodlar sadece bir kez gösterilir; yenileri üretmek eskilerini
            geçersiz kılar.
          </p>
          <p className="mt-2 text-xs text-muted">
            Kalan kod: <span className="numerals text-foreground">{remaining}</span>
            {generated ? ` · Son üretim: ${new Date(generated).toLocaleString('tr-TR')}` : ''}
          </p>

          <form onSubmit={onGenerate} className="mt-4 grid max-w-md gap-3">
            <label className="grid gap-1.5">
              <span className="text-xs uppercase tracking-[0.14em] text-muted">Mevcut şifre</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className={field}
              />
            </label>
            {totpEnabled && (
              <label className="grid gap-1.5">
                <span className="text-xs uppercase tracking-[0.14em] text-muted">2FA kodu</span>
                <input
                  type="text"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  className={`${field} numerals`}
                  placeholder="6 haneli kod"
                />
              </label>
            )}
            <div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-border px-5 text-sm font-medium transition hover:bg-background disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                {busy
                  ? 'Üretiliyor...'
                  : remaining > 0
                    ? 'Kodları yeniden üret'
                    : 'Kurtarma kodları üret'}
              </button>
            </div>
          </form>

          {codes && (
            <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-medium">Bu kodları şimdi kaydedin</p>
              <p className="mt-1 text-amber-900">
                Bu pencere kapandıktan sonra kodlar tekrar gösterilmeyecek.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {codes.map((code) => (
                  <code key={code} className="rounded bg-white/80 px-2 py-1 text-xs numerals">
                    {code}
                  </code>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={copyCodes}
                  className="inline-flex items-center gap-2 rounded-full border border-amber-400 px-3 py-1.5 text-xs font-medium hover:bg-amber-100"
                >
                  <Copy className="h-3.5 w-3.5" /> Kopyala
                </button>
                <button
                  type="button"
                  onClick={downloadCodes}
                  className="inline-flex items-center gap-2 rounded-full border border-amber-400 px-3 py-1.5 text-xs font-medium hover:bg-amber-100"
                >
                  <Download className="h-3.5 w-3.5" /> İndir
                </button>
              </div>
            </div>
          )}

          {msg && (
            <p
              className={`mt-3 text-sm ${msg.ok ? 'text-emerald-700' : 'text-danger'}`}
              role={msg.ok ? 'status' : 'alert'}
            >
              {msg.text}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
