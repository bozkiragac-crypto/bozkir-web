'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldAlert } from 'lucide-react';
import { completeForcedPasswordChange } from '@/lib/admin/safe-actions';

const field =
  'h-11 w-full rounded-md border border-border bg-surface px-3 text-sm outline-none focus:border-foreground';

export function ForcePasswordChange({ username }: { username: string }) {
  const router = useRouter();
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 8) return setError('Yeni şifre en az 8 karakter olmalı.');
    if (next !== confirm) return setError('Yeni şifreler eşleşmiyor.');
    setBusy(true);
    const res = await completeForcedPasswordChange(next);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Şifre güncellenemedi.');
    router.replace('/admin');
    router.refresh();
  }

  return (
    <main className="flex min-h-svh items-center justify-center px-5">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-xl border border-border bg-surface p-8"
      >
        <p className="flex items-center gap-2 text-eyebrow text-amber-700">
          <ShieldAlert className="h-4 w-4" /> Şifre sıfırlandı
        </p>
        <h1 className="mt-4 text-2xl font-medium tracking-tight">Yeni şifre belirleyin</h1>
        <p className="mt-3 text-sm text-muted-strong">
          <span className="font-medium text-foreground">{username}</span> hesabı için geçici şifre
          kullanıldı. Devam etmek için yeni şifrenizi belirleyin.
        </p>

        <div className="mt-6 grid gap-4">
          <label className="grid gap-1">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">
              Yeni şifre (min 8)
            </span>
            <input
              className={field}
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-xs tracking-[0.14em] text-muted uppercase">
              Yeni şifre (tekrar)
            </span>
            <input
              className={field}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
        </div>

        {error && (
          <p
            className="mt-4 rounded-md border border-red-200 bg-surface-2 p-3 text-sm text-danger"
            role="alert"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Şifreyi kaydet ve devam et
        </button>
      </form>
    </main>
  );
}
