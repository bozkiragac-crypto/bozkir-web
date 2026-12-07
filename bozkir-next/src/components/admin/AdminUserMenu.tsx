'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { signOut } from '@/app/admin/actions';

export function AdminUserMenu({
  username,
  role,
  className,
}: {
  username: string;
  role: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const initial = (username.trim()[0] || 'Y').toUpperCase();

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      // Çıkışta da tam gezinme: panel kabuğu giriş sayfasına taşınmasın.
      window.location.assign('/admin/login');
    }
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex w-full items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-left text-foreground transition-colors',
          'hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30',
        )}
      >
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background"
        >
          {initial}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{username}</span>
          <span className="block truncate text-[0.65rem] uppercase tracking-[0.14em] text-muted">
            {role}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            'h-4 w-4 shrink-0 text-muted-strong transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Kullanıcı menüsü"
          className="absolute inset-x-0 bottom-full z-50 mb-2 rounded-2xl border border-border bg-surface p-1.5 text-foreground shadow-[0_24px_60px_-24px_rgba(0,0,0,0.45)] ring-1 ring-black/[0.03]"
        >
          <Link
            href="/admin/hesap"
            prefetch={false}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:bg-surface-2"
          >
            <UserRound className="h-4 w-4 text-muted-strong" aria-hidden />
            Hesabım
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:bg-surface-2 disabled:opacity-60"
          >
            <LogOut className="h-4 w-4 text-muted-strong" aria-hidden />
            {signingOut ? 'Çıkış yapılıyor...' : 'Çıkış Yap'}
          </button>
        </div>
      )}
    </div>
  );
}
