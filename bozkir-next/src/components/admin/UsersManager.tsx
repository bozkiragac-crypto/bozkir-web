'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, Save, KeyRound, ShieldOff, RotateCcw } from 'lucide-react';
import {
  createUser,
  updateUser,
  deleteUser,
  resetUserTotp,
  resetUserPassword,
  invalidateUserRecoveryCodes,
  type UserInput,
} from '@/lib/admin/safe-actions';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/datetime';
import { useToast } from '@/components/ui/ToastProvider';
import { Dropdown } from '@/components/ui/Dropdown';

export interface AdminUserRow {
  id: string;
  username: string | null;
  email: string | null;
  name: string | null;
  role: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

const field =
  'h-11 w-full rounded-md border border-border bg-surface px-3 text-sm outline-none focus:border-foreground';

function fmt(d: string | null) {
  return formatDateTime(d);
}

export function UsersManager({ users, currentId }: { users: AdminUserRow[]; currentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const toast = useToast();

  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(
    null,
  );

  async function run<T extends { ok: boolean; error?: string }>(fn: () => Promise<T>): Promise<T> {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? 'İşlem başarısız.');
      toast(res.error ?? 'İşlem başarısız.');
    } else {
      toast('İşlem tamamlandı.');
      router.refresh();
    }
    return res;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">Kullanıcılar</h1>
          <p className="mt-1 text-sm text-muted-strong">{users.length} yönetici hesabı</p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> Yeni Kullanıcı
        </button>
      </div>

      {error && (
        <p className="mt-4 rounded-md border border-red-200 bg-surface-2 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {tempPassword && (
        <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-medium">Geçici şifre oluşturuldu: {tempPassword.username}</p>
          <p className="mt-2 rounded bg-white/70 px-3 py-2 font-mono text-base tracking-wide">
            {tempPassword.password}
          </p>
          <p className="mt-2 text-amber-900">
            Bu şifre yalnızca şimdi gösteriliyor. Kullanıcı bu şifreyle giriş yapınca yeni şifresini
            belirleyecek; 2FA sıfırlanacak.
          </p>
          <button
            type="button"
            onClick={() => setTempPassword(null)}
            className="mt-3 rounded-full border border-amber-300 px-4 py-1.5 text-xs font-medium hover:bg-amber-100"
          >
            Kapat
          </button>
        </div>
      )}

      {creating && (
        <CreateForm
          busy={busy}
          onCancel={() => setCreating(false)}
          onSubmit={(input) =>
            run(() => createUser(input)).then((res) => res.ok && setCreating(false))
          }
        />
      )}

      <div className="mt-6 overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-surface text-foreground">
            <tr>
              <th className="p-4 font-medium">Kullanıcı adı</th>
              <th className="p-4 font-medium">Ad</th>
              <th className="p-4 font-medium">Rol</th>
              <th className="p-4 font-medium">Durum</th>
              <th className="p-4 font-medium">2FA</th>
              <th className="p-4 font-medium">Şifre</th>
              <th className="p-4 font-medium">Son giriş</th>
              <th className="p-4" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <UserRow
                key={u.id}
                user={u}
                isSelf={u.id === currentId}
                busy={busy}
                onRun={run}
                onTempPassword={(username, password) => setTempPassword({ username, password })}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CreateForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: UserInput) => void;
}) {
  const [form, setForm] = useState<UserInput>({
    username: '',
    name: '',
    email: '',
    role: 'editor',
    isActive: true,
    password: '',
  });
  return (
    <div className="mt-6 rounded-xl border border-border bg-surface p-5">
      <p className="font-medium">Yeni kullanıcı</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1">
          <span className="text-xs uppercase tracking-[0.14em] text-muted">Kullanıcı adı *</span>
          <input
            className={field}
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs uppercase tracking-[0.14em] text-muted">Ad</span>
          <input
            className={field}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs uppercase tracking-[0.14em] text-muted">E-posta</span>
          <input
            className={field}
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs uppercase tracking-[0.14em] text-muted">Rol</span>
          <Dropdown
            className="w-full"
            ariaLabel="Rol"
            align="start"
            triggerClassName="bg-surface"
            value={form.role}
            onChange={(v) => setForm({ ...form, role: v as 'owner' | 'editor' })}
            options={[
              { value: 'editor', label: 'Editör' },
              { value: 'owner', label: 'Sahip' },
            ]}
          />
        </label>
        <label className="grid gap-1 sm:col-span-2">
          <span className="text-xs uppercase tracking-[0.14em] text-muted">
            İlk şifre * (min 8)
          </span>
          <input
            className={field}
            type="text"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
      </div>
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => onSubmit(form)}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background disabled:opacity-50"
        >
          <Save className="h-4 w-4" /> Kaydet
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-full border border-border px-5 text-sm"
        >
          İptal
        </button>
      </div>
    </div>
  );
}

function UserRow({
  user,
  isSelf,
  busy,
  onRun,
  onTempPassword,
}: {
  user: AdminUserRow;
  isSelf: boolean;
  busy: boolean;
  onRun: <T extends { ok: boolean; error?: string }>(fn: () => Promise<T>) => Promise<T>;
  onTempPassword: (username: string, password: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<UserInput>({
    id: user.id,
    username: user.username ?? '',
    name: user.name ?? '',
    email: user.email ?? '',
    role: (user.role as 'owner' | 'editor') ?? 'editor',
    isActive: user.isActive,
    password: '',
  });

  if (editing) {
    return (
      <tr className="border-t border-border bg-surface-2/50">
        <td className="p-4">
          <input
            className={field}
            aria-label="Kullanıcı adı"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </td>
        <td className="p-4">
          <input
            className={field}
            aria-label="Ad"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </td>
        <td className="p-4">
          <Dropdown
            className="w-full"
            ariaLabel="Rol"
            align="start"
            triggerClassName="bg-surface"
            value={form.role}
            onChange={(v) => setForm({ ...form, role: v as 'owner' | 'editor' })}
            options={[
              { value: 'editor', label: 'Editör' },
              { value: 'owner', label: 'Sahip' },
            ]}
          />
        </td>
        <td className="p-4">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Aktif
          </label>
        </td>
        <td className="p-4 text-muted-strong">{user.totpEnabled ? 'Açık' : '—'}</td>
        <td className="p-4 text-muted-strong">
          {user.mustChangePassword ? 'Değiştirilmeli' : 'Normal'}
        </td>
        <td className="p-4 text-muted-strong">{fmt(user.lastLoginAt)}</td>
        <td className="p-4 text-right">
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onRun(() => updateUser(form as UserInput & { id: string })).then(
                  (res) => res.ok && setEditing(false),
                )
              }
              className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
            >
              Kaydet
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md border border-border px-3 py-1.5 text-xs"
            >
              İptal
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-border">
      <td className="p-4 font-medium">
        {user.username}
        {isSelf && (
          <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-[0.6rem] uppercase text-muted">
            siz
          </span>
        )}
      </td>
      <td className="p-4 text-muted-strong">{user.name ?? '—'}</td>
      <td className="p-4">
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-xs',
            user.role === 'owner'
              ? 'bg-foreground text-background'
              : 'bg-surface-2 text-muted-strong',
          )}
        >
          {user.role === 'owner' ? 'Sahip' : 'Editör'}
        </span>
      </td>
      <td className="p-4">
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-xs',
            user.isActive ? 'bg-surface-2 text-success' : 'bg-surface-2 text-muted-strong',
          )}
        >
          {user.isActive ? 'Aktif' : 'Pasif'}
        </span>
      </td>
      <td className="p-4">
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-xs',
            user.totpEnabled ? 'bg-surface-2 text-success' : 'bg-surface-2 text-muted-strong',
          )}
        >
          {user.totpEnabled ? 'Açık' : 'Kapalı'}
        </span>
      </td>
      <td className="p-4">
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-xs',
            user.mustChangePassword
              ? 'bg-amber-100 text-amber-800'
              : 'bg-surface-2 text-muted-strong',
          )}
        >
          {user.mustChangePassword ? 'Değiştirilmeli' : 'Normal'}
        </span>
      </td>
      <td className="p-4 text-muted-strong">{fmt(user.lastLoginAt)}</td>
      <td className="p-4 text-right">
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            <KeyRound className="h-3.5 w-3.5" /> Düzenle
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  `${user.username} için geçici şifre üretilsin mi? Kullanıcı ilk girişte yeni şifre belirleyecek.`,
                )
              ) {
                void onRun(() => resetUserPassword(user.id)).then((res) => {
                  if (res.ok && res.temporaryPassword) {
                    onTempPassword(user.username ?? 'Kullanıcı', res.temporaryPassword);
                  }
                });
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-strong hover:border-amber-300 hover:text-amber-700 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Şifreyi sıfırla
          </button>
          {user.totpEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    `${user.username} için 2FA sıfırlansın mı? Kullanıcı bir sonraki girişte kurulum yapar.`,
                  )
                ) {
                  onRun(() => resetUserTotp(user.id));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-strong hover:border-amber-300 hover:text-amber-700 disabled:opacity-50"
            >
              <ShieldOff className="h-3.5 w-3.5" /> 2FA sıfırla
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  `${user.username} için kurtarma kodları geçersiz kılınsın mı? Kodlar görüntülenmez, yalnızca iptal edilir.`,
                )
              ) {
                onRun(() => invalidateUserRecoveryCodes(user.id));
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-strong hover:border-amber-300 hover:text-amber-700 disabled:opacity-50"
          >
            <ShieldOff className="h-3.5 w-3.5" /> Kurtarma kodlarını iptal et
          </button>
          {!isSelf && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (confirm(`${user.username} silinsin mi?`)) onRun(() => deleteUser(user.id));
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-strong hover:border-red-300 hover:text-danger disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Sil
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
