import { getCurrentAdmin } from '@/lib/admin/guard';
import { PasswordForm } from '@/components/admin/PasswordForm';
import { TotpSettings } from '@/components/admin/TotpSettings';
import { RecoveryCodesSettings } from '@/components/admin/RecoveryCodesSettings';
import { formatDateTime } from '@/lib/datetime';
import { getDb } from '@/lib/db/client';
import { adminRecoveryCodes } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

export default async function AdminAccountPage() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return (
      <p className="rounded-lg border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">
        Oturum bulunamadı.
      </p>
    );
  }

  const db = getDb();
  let remaining = 0;
  let generatedAt: string | null = null;
  if (db) {
    const rows = await db
      .select({
        usedAt: adminRecoveryCodes.usedAt,
        createdAt: adminRecoveryCodes.createdAt,
      })
      .from(adminRecoveryCodes)
      .where(eq(adminRecoveryCodes.userId, admin.id));
    remaining = rows.filter((r) => !r.usedAt).length;
    generatedAt = rows.length
      ? (rows
          .map((r) => r.createdAt)
          .sort((a, b) => (b?.getTime() ?? 0) - (a?.getTime() ?? 0))[0]
          ?.toISOString() ?? null)
      : null;
  }

  return (
    <div>
      <h1 className="text-2xl font-medium tracking-tight">Hesabım</h1>
      <p className="mt-2 text-sm text-muted-strong">
        {admin.username} · {admin.role === 'owner' ? 'Sahip' : 'Editör'}
        {admin.lastLoginAt ? ` · son giriş ${formatDateTime(admin.lastLoginAt, 'medium')}` : ''}
      </p>

      <PasswordForm />

      <div className="mt-6">
        <TotpSettings enabled={admin.totpEnabled ?? false} />
      </div>

      <div className="mt-6">
        <RecoveryCodesSettings
          initialRemaining={remaining}
          generatedAt={generatedAt}
          totpEnabled={admin.totpEnabled ?? false}
        />
      </div>
    </div>
  );
}
