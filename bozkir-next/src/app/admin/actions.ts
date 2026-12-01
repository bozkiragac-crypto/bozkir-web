'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { revalidatePath, revalidateTag } from 'next/cache';
import { getDb } from '@/lib/db/client';
import {
  adminRecoveryCodes,
  adminUsers,
  brands,
  campaigns,
  catalogs,
  categories,
  contentBlocks,
  contentItems,
  products,
  quoteRequests,
} from '@/lib/db/schema';
import { createSession, destroySession } from '@/lib/auth/session';
import {
  parseImageField,
  serializeImageField,
  validateUpload,
  validateImageSignature,
  MAX_PDF_MB,
  ALLOWED_PDF_MIME,
} from '@/lib/media';
import { optimizeImage } from '@/lib/image-optimize';
import { safeHref } from '@/lib/safe-url';
import { DATA_TAGS } from '@/lib/data/tags';
import { deleteObject, putObject, publicUrl, toObjectKey } from '@/lib/storage/s3';
import { logActivity, requireAdminUser, requireOwner } from '@/lib/admin/guard';
import { createTotpSecret, totpKeyUri, verifyTotp } from '@/lib/auth/totp';
import { decryptTotpSecret, encryptTotpSecret } from '@/lib/auth/totp-crypto';
import {
  generateRecoveryCodes,
  normalizeRecoveryCode,
  verifyRecoveryCodeHash,
} from '@/lib/auth/recovery-codes';
import { parseCsv } from '@/lib/csv';
import { categorySlugOf } from '@/lib/data/category-key';
import { isQuoteStatus, type QuoteStatus } from '@/lib/quotes/status';
import { isRateLimited, pickClientIp, resetRateLimit } from '@/lib/ratelimit';
import { slugify } from '@/lib/slug';
import { parseAvailabilityStatus } from '@/lib/product-availability';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}
function trimStr(value: unknown, max = 2000): string {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}
function optStr(value: unknown, max = 2000): string | null {
  const v = trimStr(value, max);
  return v ? v : null;
}
function safeSortOrder(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}
function isSafeMediaOwnerId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}
const MEDIA_DELETE_PREFIXES = [
  'products/',
  'campaigns/',
  'content/',
  'catalogs/',
  'drafts/',
  'brands/',
  'categories/',
] as const;
function canDeleteMediaKey(key: string): boolean {
  return MEDIA_DELETE_PREFIXES.some((p) => key.startsWith(p));
}

function extOf(name: string, type: string) {
  const fromName = name.split('.').pop()?.toLowerCase();
  if (fromName && /^(jpe?g|png|webp|avif|pdf)$/.test(fromName))
    return fromName === 'jpg' ? 'jpg' : fromName;
  if (type === 'application/pdf') return 'pdf';
  if (type === 'image/png') return 'png';
  if (type === 'image/avif') return 'avif';
  if (type === 'image/webp') return 'webp';
  return 'jpg';
}

/** Veri Ã¶nbelleÄŸini (etiket) ve ilgili sayfalarÄ± tazeler. */
async function flushSiteCaches() {
  revalidateTag(DATA_TAGS.products);
  revalidateTag(DATA_TAGS.content);
  revalidateTag(DATA_TAGS.campaigns);
  revalidateTag(DATA_TAGS.catalogs);
  // KÃ¶k layout'u geÃ§ersiz kÄ±lmak admin RSC aÄŸacÄ±nÄ± da tazeliyor; formun
  // `router.push` Ã§aÄŸrÄ±sÄ± bu tazelemeyle yarÄ±ÅŸÄ±yor ve DOM liste sayfasÄ±na
  // geÃ§mesine raÄŸmen URL `/yeni` kalabiliyordu. YalnÄ±zca public locale
  // aÄŸaÃ§larÄ±nÄ± tazele; admin zaten force-dynamic.
  for (const locale of ['tr', 'en', 'ar']) {
    revalidatePath(`/${locale}`, 'layout');
  }
}

/* ---------------- Auth ---------------- */

export interface SignInResult {
  ok: boolean;
  error?: string;
  /** Åifre doÄŸru ancak 2FA kodu gerekli. */
  requiresTotp?: boolean;
}

const MAX_LOGIN_ATTEMPTS = Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5);
const LOGIN_LOCK_MINUTES = Number(process.env.LOGIN_LOCK_MINUTES ?? 15);

export async function signIn(
  identifier: string,
  password: string,
  totp?: string,
): Promise<SignInResult> {
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = identifier.trim().toLowerCase();
  if (!id || !password) return { ok: false, error: 'KullanÄ±cÄ± adÄ± ve ÅŸifre gerekli.' };

  let ip = 'unknown';
  try {
    ip = pickClientIp((await headers()) as unknown as Headers);
  } catch {
    // BaÅŸlÄ±k okunamazsa IP anahtarÄ± 'unknown' olarak kalÄ±r.
  }

  const rows = await db
    .select()
    .from(adminUsers)
    .where(or(eq(adminUsers.username, id), eq(adminUsers.email, id)))
    .limit(1);
  const user = rows[0];
  if (!user || !user.isActive) return { ok: false, error: 'KullanÄ±cÄ± adÄ± veya ÅŸifre hatalÄ±.' };

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    // Kilit baÅŸkasÄ±nÄ±n hatalÄ± denemelerinden gelmiÅŸ olabilir; kalan sÃ¼reyi bildir
    // ve sayacÄ± tÃ¼ketme. DoÄŸru ÅŸifre aÅŸaÄŸÄ±da kiliti her zaman temizler.
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const mins = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
      return {
        ok: false,
        error: `Hesap geÃ§ici olarak kilitli. ${mins} dakika sonra tekrar deneyin.`,
      };
    }

    // SayaÃ§lar yalnÄ±zca gerÃ§ekten yanlÄ±ÅŸ ÅŸifre girildiÄŸinde artar.
    const accountKey = `login:${id}:${ip}`;
    const ipKey = `login-ip:${ip}`;
    const accountLimited = isRateLimited(accountKey, 10);
    const ipLimited = isRateLimited(ipKey, 30);
    if (accountLimited || ipLimited) {
      return {
        ok: false,
        error: 'Ã‡ok fazla giriÅŸ denemesi. LÃ¼tfen birkaÃ§ dakika sonra tekrar deneyin.',
      };
    }

    const attempts = (user.failedAttempts ?? 0) + 1;
    const shouldLock = attempts >= MAX_LOGIN_ATTEMPTS;
    await db
      .update(adminUsers)
      .set({
        failedAttempts: shouldLock ? 0 : attempts,
        lockedUntil: shouldLock ? new Date(Date.now() + LOGIN_LOCK_MINUTES * 60_000) : null,
      })
      .where(eq(adminUsers.id, user.id));
    await logActivity(
      user,
      'login_failed',
      'auth',
      user.id,
      `BaÅŸarÄ±sÄ±z giriÅŸ denemesi (${attempts})`,
    );
    return {
      ok: false,
      error: shouldLock
        ? `Ã‡ok fazla hatalÄ± deneme. Hesap ${LOGIN_LOCK_MINUTES} dakika kilitlendi.`
        : 'KullanÄ±cÄ± adÄ± veya ÅŸifre hatalÄ±.',
    };
  }

  // Åifre doÄŸruysa (baÅŸkasÄ±nÄ±n denemelerinden gelen) kilit ve sayaÃ§lar hemen temizlenir.
  resetRateLimit(`login:${id}:${ip}`);
  resetRateLimit(`login-ip:${ip}`);
  await db
    .update(adminUsers)
    .set({ failedAttempts: 0, lockedUntil: null })
    .where(eq(adminUsers.id, user.id));

  // 2FA etkinse kod doÄŸrulanmadan oturum aÃ§Ä±lmaz.
  if (user.totpEnabled && user.totpSecret) {
    if (!totp) return { ok: false, requiresTotp: true };
    let secret: string;
    try {
      secret = decryptTotpSecret(user.totpSecret);
    } catch {
      return {
        ok: false,
        requiresTotp: true,
        error: '2FA doÄŸrulanamadÄ±. YÃ¶neticiye baÅŸvurun.',
      };
    }
    const codeOk = await verifyTotp(secret, totp);
    if (!codeOk) return { ok: false, requiresTotp: true, error: 'DoÄŸrulama kodu hatalÄ±.' };
  }

  await db
    .update(adminUsers)
    .set({ lastLoginAt: new Date(), failedAttempts: 0, lockedUntil: null })
    .where(eq(adminUsers.id, user.id));
  await createSession({
    sub: user.id,
    username: user.username ?? '',
    email: user.email ?? undefined,
    name: user.name ?? user.username ?? 'YÃ¶netici',
    role: user.role ?? 'owner',
    sv: user.sessionVersion ?? 0,
    admin: true,
  });
  await logActivity(user, 'login', 'auth', user.id, 'GiriÅŸ yapÄ±ldÄ±');
  return { ok: true };
}

/**
 * SÄ±fÄ±rlanan hesaplar iÃ§in: mevcut ÅŸifre doÄŸrulanmadan yeni ÅŸifre belirler.
 * Sadece mustChangePassword=true iken kullanÄ±labilir.
 */
export async function completeForcedPasswordChange(
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!admin.mustChangePassword) {
    return { ok: false, error: 'Bu hesap iÃ§in zorunlu ÅŸifre deÄŸiÅŸimi beklenmiyor.' };
  }
  const next = typeof newPassword === 'string' ? newPassword : '';
  if (!next || next.length < 8)
    return { ok: false, error: 'Yeni ÅŸifre en az 8 karakter olmalÄ±.' };
  if (next.length > 128) return { ok: false, error: 'Yeni ÅŸifre Ã§ok uzun.' };

  const passwordHash = await bcrypt.hash(next, 12);
  await db
    .update(adminUsers)
    .set({
      passwordHash,
      failedAttempts: 0,
      lockedUntil: null,
      totpSecret: null,
      totpEnabled: false,
      mustChangePassword: false,
      sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
    })
    .where(eq(adminUsers.id, admin.id));
  const refreshed = await db
    .select({ sessionVersion: adminUsers.sessionVersion })
    .from(adminUsers)
    .where(eq(adminUsers.id, admin.id))
    .limit(1);
  await createSession({
    sub: admin.id,
    username: admin.username ?? '',
    email: admin.email ?? undefined,
    name: admin.name ?? admin.username ?? 'YÃ¶netici',
    role: admin.role ?? 'owner',
    sv: refreshed[0]?.sessionVersion ?? (admin.sessionVersion ?? 0) + 1,
    admin: true,
  });
  await logActivity(
    admin,
    'update',
    'auth',
    admin.id,
    'GeÃ§ici ÅŸifre sonrasÄ± yeni ÅŸifre belirlendi',
  );
  return { ok: true };
}

/**
 * KullanÄ±cÄ±nÄ±n kendi ÅŸifresini deÄŸiÅŸtirmesi (her rol). Mevcut ÅŸifre
 * doÄŸrulanmadan deÄŸiÅŸmez; baÅŸarÄ±lÄ± deÄŸiÅŸimde kilit/deneme sayacÄ± sÄ±fÄ±rlanÄ±r.
 */
export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const current = typeof currentPassword === 'string' ? currentPassword : '';
  const next = typeof newPassword === 'string' ? newPassword : '';
  if (!current) return { ok: false, error: 'Mevcut ÅŸifre gerekli.' };
  if (!next || next.length < 8) {
    return { ok: false, error: 'Yeni ÅŸifre en az 8 karakter olmalÄ±.' };
  }
  if (next.length > 128) {
    return { ok: false, error: 'Yeni ÅŸifre Ã§ok uzun.' };
  }
  if (next === current) {
    return { ok: false, error: 'Yeni ÅŸifre mevcut ÅŸifreyle aynÄ± olamaz.' };
  }

  const rows = await db.select().from(adminUsers).where(eq(adminUsers.id, admin.id)).limit(1);
  const user = rows[0];
  if (!user) return { ok: false, error: 'KullanÄ±cÄ± bulunamadÄ±.' };

  const valid = await bcrypt.compare(current, user.passwordHash);
  if (!valid) return { ok: false, error: 'Mevcut ÅŸifre hatalÄ±.' };

  const passwordHash = await bcrypt.hash(next, 12);
  await db
    .update(adminUsers)
    .set({
      passwordHash,
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
    })
    .where(eq(adminUsers.id, admin.id));
  const refreshed = await db
    .select({ sessionVersion: adminUsers.sessionVersion })
    .from(adminUsers)
    .where(eq(adminUsers.id, admin.id))
    .limit(1);
  await createSession({
    sub: admin.id,
    username: admin.username ?? '',
    email: admin.email ?? undefined,
    name: admin.name ?? admin.username ?? 'YÃ¶netici',
    role: admin.role ?? 'owner',
    sv: refreshed[0]?.sessionVersion ?? (admin.sessionVersion ?? 0) + 1,
    admin: true,
  });
  await logActivity(admin, 'update', 'auth', admin.id, 'Åifre deÄŸiÅŸtirildi');
  return { ok: true };
}

/** 2FA kurulumu baÅŸlatÄ±r: secret + otpauth URI dÃ¶ndÃ¼rÃ¼r (henÃ¼z etkinleÅŸtirmez). */
export async function startTotpSetup(): Promise<{
  ok: boolean;
  secret?: string;
  uri?: string;
  error?: string;
}> {
  const admin = await requireAdminUser();
  const account =
    (admin.username ?? admin.email ?? 'admin').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 64) ||
    'admin';
  const secret = createTotpSecret();
  const uri = totpKeyUri(account, secret);
  return { ok: true, secret, uri };
}

/** Girilen kodla 2FA'yÄ± doÄŸrulayÄ±p etkinleÅŸtirir. */
export async function enableTotp(
  secret: string,
  code: string,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  const cleanSecret = typeof secret === 'string' ? secret.trim().replace(/\s+/g, '') : '';
  const cleanCode = typeof code === 'string' ? code.trim() : '';
  if (!/^[A-Z2-7]{16,128}$/i.test(cleanSecret)) {
    return { ok: false, error: 'GeÃ§ersiz 2FA anahtarÄ±.' };
  }
  const ok = await verifyTotp(cleanSecret, cleanCode);
  if (!ok) return { ok: false, error: 'Kod doÄŸrulanamadÄ±.' };
  await db
    .update(adminUsers)
    .set({ totpSecret: encryptTotpSecret(cleanSecret), totpEnabled: true })
    .where(eq(adminUsers.id, admin.id));
  await logActivity(admin, 'update', 'auth', admin.id, '2FA etkinleÅŸtirildi');
  return { ok: true };
}

/** 2FA'yÄ± kapatÄ±r (mevcut kod gerekir). */
export async function disableTotp(code: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!admin.totpSecret || !admin.totpEnabled) return { ok: false, error: '2FA zaten kapalÄ±.' };
  const cleanCode = typeof code === 'string' ? code.trim() : '';
  let secret: string;
  try {
    secret = decryptTotpSecret(admin.totpSecret);
  } catch {
    return { ok: false, error: '2FA secret okunamadÄ±. YÃ¶neticiye baÅŸvurun.' };
  }
  const ok = await verifyTotp(secret, cleanCode);
  if (!ok) return { ok: false, error: 'Kod doÄŸrulanamadÄ±.' };
  await db
    .update(adminUsers)
    .set({ totpEnabled: false, totpSecret: null })
    .where(eq(adminUsers.id, admin.id));
  await logActivity(admin, 'update', 'auth', admin.id, '2FA kapatÄ±ldÄ±');
  return { ok: true };
}

export async function generateOwnRecoveryCodes(input: {
  password: string;
  totpCode?: string;
}): Promise<{ ok: boolean; error?: string; codes?: string[] }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const password = typeof input?.password === 'string' ? input.password : '';
  if (!password) return { ok: false, error: 'Mevcut ÅŸifre gerekli.' };
  const valid = await bcrypt.compare(password, admin.passwordHash);
  if (!valid) return { ok: false, error: 'Mevcut ÅŸifre hatalÄ±.' };

  if (admin.totpEnabled && admin.totpSecret) {
    const totpCode = typeof input?.totpCode === 'string' ? input.totpCode.trim() : '';
    let secret: string;
    try {
      secret = decryptTotpSecret(admin.totpSecret);
    } catch {
      return { ok: false, error: '2FA doÄŸrulanamadÄ±. YÃ¶neticiye baÅŸvurun.' };
    }
    const ok = await verifyTotp(secret, totpCode);
    if (!ok) return { ok: false, error: 'DoÄŸrulama kodu hatalÄ±.' };
  }

  const { plainCodes, hashes } = await generateRecoveryCodes(10);
  await db.delete(adminRecoveryCodes).where(eq(adminRecoveryCodes.userId, admin.id));
  for (const codeHash of hashes) {
    await db.insert(adminRecoveryCodes).values({ userId: admin.id, codeHash });
  }
  await logActivity(
    admin,
    'recovery_codes_generated',
    'auth',
    admin.id,
    'Kurtarma kodlarÄ± Ã¼retildi',
  );
  return { ok: true, codes: plainCodes };
}

export async function getOwnRecoveryCodeStatus(): Promise<{
  ok: boolean;
  error?: string;
  remaining?: number;
  generatedAt?: string | null;
}> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  const rows = await db
    .select({
      id: adminRecoveryCodes.id,
      usedAt: adminRecoveryCodes.usedAt,
      createdAt: adminRecoveryCodes.createdAt,
    })
    .from(adminRecoveryCodes)
    .where(eq(adminRecoveryCodes.userId, admin.id));
  const remaining = rows.filter((r) => !r.usedAt).length;
  const generatedAt = rows.length
    ? (rows
        .map((r) => r.createdAt)
        .sort((a, b) => (b?.getTime() ?? 0) - (a?.getTime() ?? 0))[0]
        ?.toISOString() ?? null)
    : null;
  return { ok: true, remaining, generatedAt };
}

const SELF_RESET_ERROR = 'Bilgiler doÄŸrulanamadÄ± veya kod geÃ§ersiz.';

async function applySelfPasswordReset(
  user: typeof adminUsers.$inferSelect,
  newPassword: string,
  method: 'totp' | 'recovery_code',
): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const next = typeof newPassword === 'string' ? newPassword : '';
  if (!next || next.length < 8)
    return { ok: false, error: 'Yeni ÅŸifre en az 8 karakter olmalÄ±.' };
  if (next.length > 128) return { ok: false, error: 'Yeni ÅŸifre Ã§ok uzun.' };

  const passwordHash = await bcrypt.hash(next, 12);
  await db
    .update(adminUsers)
    .set({
      passwordHash,
      failedAttempts: 0,
      lockedUntil: null,
      totpSecret: null,
      totpEnabled: false,
      mustChangePassword: false,
      sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
    })
    .where(eq(adminUsers.id, user.id));

  await db.delete(adminRecoveryCodes).where(eq(adminRecoveryCodes.userId, user.id));

  await logActivity(
    { id: user.id, username: user.username ?? user.email ?? 'kullanÄ±cÄ±' },
    'self_password_reset',
    'auth',
    user.id,
    `Åifre self-service sÄ±fÄ±rlandÄ± (${method})`,
  );
  return { ok: true };
}

export async function selfResetPassword(input: {
  identifier: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const identifier = trimStr(input?.identifier, 320).toLowerCase();
  const code = trimStr(input?.code, 120);
  const newPassword = typeof input?.newPassword === 'string' ? input.newPassword : '';
  if (!identifier || !code) return { ok: false, error: SELF_RESET_ERROR };

  let ip = 'unknown';
  try {
    ip = pickClientIp((await headers()) as unknown as Headers);
  } catch {
    // ignore
  }
  const rlKey = `self-reset:${identifier}:${ip}`;
  const ipKey = `self-reset-ip:${ip}`;
  if (isRateLimited(rlKey, 5) || isRateLimited(ipKey, 20)) {
    return { ok: false, error: 'Ã‡ok fazla deneme. LÃ¼tfen birkaÃ§ dakika sonra tekrar deneyin.' };
  }

  const rows = await db
    .select()
    .from(adminUsers)
    .where(or(eq(adminUsers.username, identifier), eq(adminUsers.email, identifier)))
    .limit(1);
  const user = rows[0];
  if (!user || !user.isActive) return { ok: false, error: SELF_RESET_ERROR };

  const totpCandidate = code.replace(/\s+/g, '');
  if (/^\d{6}$/.test(totpCandidate) && user.totpEnabled && user.totpSecret) {
    let secret: string;
    try {
      secret = decryptTotpSecret(user.totpSecret);
    } catch {
      return { ok: false, error: SELF_RESET_ERROR };
    }
    const ok = await verifyTotp(secret, totpCandidate);
    if (!ok) return { ok: false, error: SELF_RESET_ERROR };
    resetRateLimit(rlKey);
    resetRateLimit(ipKey);
    return applySelfPasswordReset(user, newPassword, 'totp');
  }

  const normalized = normalizeRecoveryCode(code);
  if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(normalized)) {
    return { ok: false, error: SELF_RESET_ERROR };
  }
  const recoveryRows = await db
    .select({
      id: adminRecoveryCodes.id,
      codeHash: adminRecoveryCodes.codeHash,
      usedAt: adminRecoveryCodes.usedAt,
    })
    .from(adminRecoveryCodes)
    .where(and(eq(adminRecoveryCodes.userId, user.id), sql`${adminRecoveryCodes.usedAt} IS NULL`));
  for (const row of recoveryRows) {
    if (await verifyRecoveryCodeHash(normalized, row.codeHash)) {
      resetRateLimit(rlKey);
      resetRateLimit(ipKey);
      return applySelfPasswordReset(user, newPassword, 'recovery_code');
    }
  }
  return { ok: false, error: SELF_RESET_ERROR };
}

export async function signOut(): Promise<void> {
  const user = await requireAdminUser().catch(() => null);
  if (user) await logActivity(user, 'logout', 'auth', user.id, 'Ã‡Ä±kÄ±ÅŸ yapÄ±ldÄ±');
  await destroySession();
}

/* ---------------- Medya (SeaweedFS / S3) ---------------- */

const MEDIA_FOLDERS = ['products', 'campaigns', 'content', 'catalogs', 'quotes'] as const;
type MediaFolder = (typeof MEDIA_FOLDERS)[number];

export async function uploadMedia(
  formData: FormData,
  folder: MediaFolder,
  ownerId?: string,
): Promise<{ url?: string; error?: string }> {
  const admin = await requireAdminUser();

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Dosya seÃ§ilmedi.' };

  if (!MEDIA_FOLDERS.includes(folder)) return { error: 'GeÃ§ersiz klasÃ¶r.' };
  const safeOwner =
    typeof ownerId === 'string' && isSafeMediaOwnerId(ownerId.trim()) ? ownerId.trim() : 'drafts';

  const isPdf = ALLOWED_PDF_MIME.includes(file.type);
  if (isPdf) {
    if (file.size > MAX_PDF_MB * 1024 * 1024)
      return { error: `PDF en fazla ${MAX_PDF_MB} MB olabilir.` };
  } else {
    const invalid = validateUpload(file);
    if (invalid) return { error: invalid };
  }

  const original = Buffer.from(await file.arrayBuffer());

  // UzantÄ±sÄ± deÄŸiÅŸtirilmiÅŸ dosyalar sharp'e girmeden reddedilir (imza kontrolÃ¼).
  if (!isPdf) {
    const bad = validateImageSignature(original.subarray(0, 16));
    if (bad) return { error: bad };
  } else if (original.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { error: 'PDF iÃ§eriÄŸi geÃ§ersiz.' };
  }

  let body: Buffer = original;
  let contentType = file.type || 'image/jpeg';
  let ext = extOf(file.name, file.type);

  // GÃ¶rselleri optimize et (boyut kÃ¼Ã§Ã¼ltme + WebP'ye Ã§evirme). PDF'e dokunma.
  if (!isPdf) {
    const optimized = await optimizeImage(original, contentType);
    body = optimized.buffer as Buffer;
    contentType = optimized.contentType;
    ext = optimized.ext;
  }

  const key = `${folder}/${safeOwner}/${crypto.randomUUID()}.${ext}`;
  try {
    await putObject(key, body, contentType);
  } catch {
    return { error: 'YÃ¼kleme baÅŸarÄ±sÄ±z. Depolama baÄŸlantÄ±sÄ±nÄ± kontrol edin.' };
  }
  await logActivity(admin, 'upload', 'media', key, `YÃ¼klendi: ${key}`);
  return { url: publicUrl(key) };
}

export async function deleteMedia(url: string): Promise<void> {
  const admin = await requireOwner();
  const key = typeof url === 'string' ? toObjectKey(url) : null;
  if (key && canDeleteMediaKey(key)) {
    await deleteObject(key);
    await logActivity(admin, 'delete', 'media', key, `Silindi: ${key}`);
  }
}

/** Medya kÃ¼tÃ¼phanesinden nesne anahtarÄ±yla siler. */
export async function deleteMediaKey(key: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const raw = typeof key === 'string' ? key.trim() : '';
  const objectKey =
    toObjectKey(raw) ?? (raw && !raw.includes('://') && !raw.startsWith('/') ? raw : null);
  if (!objectKey) return { ok: false, error: 'GeÃ§ersiz anahtar.' };
  if (!canDeleteMediaKey(objectKey)) return { ok: false, error: 'Bu medya anahtarÄ± silinemez.' };
  await deleteObject(objectKey);
  await logActivity(admin, 'delete', 'media', objectKey, `Silindi: ${objectKey}`);
  revalidatePath('/admin/medya');
  return { ok: true };
}

/* ---------------- ÃœrÃ¼nler ---------------- */

export interface ProductInput {
  id?: string;
  name: string;
  code: string;
  cat: string;
  face: string;
  /** VirgÃ¼lle ayrÄ±lmÄ±ÅŸ renk / kalÄ±nlÄ±k seÃ§enekleri. */
  colors?: string;
  thicknesses?: string;
  dimensions?: string;
  /** VirgÃ¼lle ayrÄ±lmÄ±ÅŸ uygulama alanlarÄ±. */
  applications?: string;
  shortDescription?: string;
  description?: string;
  descriptionEn?: string;
  descriptionAr?: string;
  technicalSpecs?: { label: string; value: string }[];
  documents?: { title: string; url: string }[];
  images: string[];
  isActive?: boolean;
  /** Ã‡ok dilli alanlar (opsiyonel); boÅŸsa TR deÄŸeri kullanÄ±lÄ±r. */
  nameEn?: string;
  nameAr?: string;
  catEn?: string;
  catAr?: string;
  seoTitle?: string;
  seoDescription?: string;
  whatsappMessage?: string;
  whatsappMessageEn?: string;
  whatsappMessageAr?: string;
  /** Temin durumu (opsiyonel): in_stock | on_order | check_availability */
  availabilityStatus?: string;
}

export async function saveProduct(
  input: ProductInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz Ã¼rÃ¼n kimliÄŸi.' };

  const name = trimStr(input.name, 300);
  const code = trimStr(input.code, 120);
  const cat = trimStr(input.cat, 200);
  if (!name || !code || !cat) return { ok: false, error: 'Ad, kod ve kategori zorunludur.' };

  // `products.code` bir seri/malzeme kodu olduÄŸu iÃ§in **tekil deÄŸildir**:
  // Ã¶rn. `PVC KENAR` kategorisindeki 105 Ã¼rÃ¼nÃ¼n kodu `PVC`, `MDF` kategorisindeki
  // 11 Ã¼rÃ¼nÃ¼n kodu `MDF`'dir. Bu nedenle kod benzersizliÄŸi zorlanmaz; aksi halde
  // mevcut Ã¼rÃ¼nlerin bÃ¼yÃ¼k kÄ±smÄ± admin'den dÃ¼zenlenemez hale gelir.
  //
  // Korunan tek kural: aynÄ± kategori + kod + ad ile **ikinci bir kayÄ±t
  // aÃ§Ä±lamaz** (41 saniye arayla oluÅŸan kazara Ã§ift kayÄ±tlarÄ± engeller).
  // DÃ¼zenleme bu kontrolde kendi kaydÄ± hariÃ§ tutulur.
  const dupes = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.code, code), eq(products.cat, cat), eq(products.name, name)))
    .limit(2);
  if (dupes.some((d) => d.id !== id)) {
    return {
      ok: false,
      error: `Bu kategoride aynÄ± kod ve adla bir Ã¼rÃ¼n zaten var: "${cat} / ${code} / ${name}". ÃœrÃ¼n kodlarÄ± seri kodu olduÄŸu iÃ§in farklÄ± Ã¼rÃ¼nler aynÄ± kodu kullanabilir, ancak aynÄ± Ã¼Ã§lÃ¼ tekrar edemez.`,
    };
  }

  const inputImages = Array.isArray(input.images) ? input.images : [];
  const keys = inputImages
    .map((u) => {
      const raw = String(u ?? '').trim();
      if (!raw) return null;
      const k = toObjectKey(raw);
      if (k) return k;
      if (/^(https?:\/\/|\/)/i.test(raw) && !raw.startsWith('data:')) return raw.slice(0, 2048);
      return null;
    })
    .filter((k): k is string => !!k)
    .slice(0, 20);
  const img = serializeImageField(keys);
  const isActive = input.isActive ?? true;
  const nameEn = optStr(input.nameEn, 300);
  const nameAr = optStr(input.nameAr, 300);
  const catEn = optStr(input.catEn, 200);
  const catAr = optStr(input.catAr, 200);
  const seoTitle = optStr(input.seoTitle, 200);
  const seoDescription = optStr(input.seoDescription, 500);
  const whatsappMessage = optStr(input.whatsappMessage, 2000);
  const whatsappMessageEn = optStr(input.whatsappMessageEn, 2000);
  const whatsappMessageAr = optStr(input.whatsappMessageAr, 2000);
  const availabilityStatus = parseAvailabilityStatus(input.availabilityStatus) ?? null;
  const face = optStr(input.face, 200);
  const colors = optStr(input.colors, 500);
  const thicknesses = optStr(input.thicknesses, 500);
  const dimensions = optStr(input.dimensions, 200);
  const applications = optStr(input.applications, 1000);
  const shortDescription = optStr(input.shortDescription, 1000);
  const description = optStr(input.description, 10000);
  const descriptionEn = optStr(input.descriptionEn, 10000);
  const descriptionAr = optStr(input.descriptionAr, 10000);
  const technicalSpecs = (Array.isArray(input.technicalSpecs) ? input.technicalSpecs : [])
    .slice(0, 40)
    .map((s) => ({ label: trimStr(s?.label, 120), value: trimStr(s?.value, 240) }))
    .filter((s) => s.label && s.value);
  const documents = (Array.isArray(input.documents) ? input.documents : [])
    .slice(0, 20)
    .map((d) => ({
      title: trimStr(d?.title, 200),
      url: safeHref(trimStr(d?.url, 2048)),
    }))
    .filter((d) => d.title && d.url);

  if (id) {
    const prev = await db
      .select({ img: products.img })
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    const oldKeys = parseImageField(prev[0]?.img ?? '')
      .map((v) => toObjectKey(v))
      .filter((k): k is string => !!k);
    const next = new Set(keys.filter((k) => toObjectKey(k)));

    await db
      .update(products)
      .set({
        name,
        code,
        cat,
        face,
        colors,
        thicknesses,
        dimensions,
        applications,
        shortDescription,
        description,
        descriptionEn,
        descriptionAr,
        technicalSpecs: technicalSpecs.length > 0 ? technicalSpecs : null,
        documents: documents.length > 0 ? documents : null,
        img,
        isActive,
        nameEn,
        nameAr,
        catEn,
        catAr,
        seoTitle,
        seoDescription,
        whatsappMessage,
        whatsappMessageEn,
        whatsappMessageAr,
        availabilityStatus,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id));

    for (const key of oldKeys) {
      if (!next.has(key)) await deleteObject(key);
    }
    await logActivity(admin, 'update', 'product', id, `ÃœrÃ¼n gÃ¼ncellendi: ${name}`);
    await flushSiteCaches();
    return { ok: true, id };
  }

  const inserted = await db
    .insert(products)
    .values({
      name,
      code,
      cat,
      face,
      colors,
      thicknesses,
      dimensions,
      applications,
      shortDescription,
      description,
      descriptionEn,
      descriptionAr,
      technicalSpecs: technicalSpecs.length > 0 ? technicalSpecs : null,
      documents: documents.length > 0 ? documents : null,
      img,
      isActive,
      nameEn,
      nameAr,
      catEn,
      catAr,
      seoTitle,
      seoDescription,
      whatsappMessage,
      whatsappMessageEn,
      whatsappMessageAr,
      availabilityStatus,
    })
    .returning({ id: products.id });

  await logActivity(admin, 'create', 'product', inserted[0]?.id, `ÃœrÃ¼n eklendi: ${name}`);
  await flushSiteCaches();
  return { ok: true, id: inserted[0]?.id };
}

export async function deleteProduct(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz Ã¼rÃ¼n kimliÄŸi.' };

  const prev = await db
    .select({ img: products.img, name: products.name })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  const keys = parseImageField(prev[0]?.img ?? '')
    .map((v) => toObjectKey(v))
    .filter((k): k is string => !!k);

  await db.delete(products).where(eq(products.id, id));
  for (const key of keys) await deleteObject(key);

  await logActivity(admin, 'delete', 'product', id, `ÃœrÃ¼n silindi: ${prev[0]?.name ?? id}`);
  await flushSiteCaches();
  return { ok: true };
}

export async function setProductActive(
  id: string,
  isActive: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz Ã¼rÃ¼n kimliÄŸi.' };
  await db
    .update(products)
    .set({ isActive: !!isActive, updatedAt: new Date() })
    .where(eq(products.id, id));
  await logActivity(
    admin,
    'update',
    'product',
    id,
    isActive ? 'ÃœrÃ¼n aktifleÅŸtirildi' : 'ÃœrÃ¼n pasifleÅŸtirildi',
  );
  await flushSiteCaches();
  return { ok: true };
}

export async function bulkDeleteProducts(ids: string[]): Promise<{ ok: boolean; deleted: number }> {
  const admin = await requireOwner();
  const db = getDb();
  const cleanIds = Array.isArray(ids)
    ? Array.from(new Set(ids.filter((id): id is string => isUuid(id)))).slice(0, 500)
    : [];
  if (!db || cleanIds.length === 0) return { ok: false, deleted: 0 };

  const rows = await db
    .select({ img: products.img })
    .from(products)
    .where(inArray(products.id, cleanIds));
  for (const row of rows) {
    const keys = parseImageField(row.img ?? '')
      .map((v) => toObjectKey(v))
      .filter((k): k is string => !!k);
    for (const key of keys) await deleteObject(key);
  }
  await db.delete(products).where(inArray(products.id, cleanIds));
  await logActivity(
    admin,
    'delete',
    'product',
    undefined,
    `${cleanIds.length} Ã¼rÃ¼n toplu silindi`,
  );
  await flushSiteCaches();
  return { ok: true, deleted: cleanIds.length };
}

export interface ImportResult {
  ok: boolean;
  error?: string;
  created: number;
  updated: number;
}

/** CSV iÃ§e aktarma: `code` ile eÅŸleÅŸeni gÃ¼nceller, yoksa ekler. */
export async function importProductsCsv(csv: string, dryRun = true): Promise<ImportResult> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.', created: 0, updated: 0 };

  // KÃ¶tÃ¼ye kullanÄ±mÄ± Ã¶nle: sÄ±nÄ±rsÄ±z CSV tek Ã§aÄŸrÄ±da DB'yi kilitleyemesin.
  const MAX_CSV_BYTES = 5 * 1024 * 1024;
  const MAX_CSV_ROWS = 5000;
  if (csv.length > MAX_CSV_BYTES) {
    return { ok: false, error: 'CSV Ã§ok bÃ¼yÃ¼k (en fazla 5 MB).', created: 0, updated: 0 };
  }

  const rows = parseCsv(csv);
  if (rows.length === 0) return { ok: false, error: 'Dosya boÅŸ.', created: 0, updated: 0 };
  if (rows.length - 1 > MAX_CSV_ROWS) {
    return {
      ok: false,
      error: `En fazla ${MAX_CSV_ROWS} satÄ±r iÃ§e aktarÄ±labilir.`,
      created: 0,
      updated: 0,
    };
  }

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const iCode = idx('code');
  const iName = idx('name');
  const iCat = idx('cat');
  if (iCode === -1 || iName === -1 || iCat === -1) {
    return {
      ok: false,
      error: 'CSV baÅŸlÄ±ÄŸÄ± code,name,cat en az iÃ§ermeli.',
      created: 0,
      updated: 0,
    };
  }
  const iFace = idx('face');
  const iImg = idx('img');
  const iActive = idx('is_active');
  const iNameEn = idx('name_en');
  const iNameAr = idx('name_ar');
  const iCatEn = idx('cat_en');
  const iCatAr = idx('cat_ar');
  const iAvailability = idx('availability_status');

  let created = 0;
  let updated = 0;

  // Mevcut Ã¼rÃ¼nleri tek sorguda Ã§ek (satÄ±r baÅŸÄ±na SELECT = N+1 Ã¶nlenir).
  const existingRows = await db
    .select({ id: products.id, code: products.code, cat: products.cat, name: products.name })
    .from(products);
  const existingMap = new Map(
    existingRows.map((p) => [`${p.code}\u0000${p.cat}\u0000${p.name}`, p.id]),
  );

  await db.transaction(async (tx) => {
    for (const r of rows.slice(1)) {
      const code = (r[iCode] ?? '').trim();
      const name = (r[iName] ?? '').trim();
      const cat = (r[iCat] ?? '').trim();
      if (!code || !name || !cat) continue;

      const face = iFace >= 0 ? (r[iFace] ?? '').trim() || null : null;
      const imgRaw = iImg >= 0 ? (r[iImg] ?? '').trim() : '';
      const img = imgRaw
        ? (toObjectKey(imgRaw) ??
          (/^(https?:\/\/|\/)/i.test(imgRaw) && !imgRaw.startsWith('data:')
            ? imgRaw.slice(0, 2048)
            : null))
        : null;
      const isActive =
        iActive >= 0 ? !/^(0|false|pasif|hayir)$/i.test((r[iActive] ?? '').trim()) : true;
      const nameEn = iNameEn >= 0 ? (r[iNameEn] ?? '').trim() || null : null;
      const nameAr = iNameAr >= 0 ? (r[iNameAr] ?? '').trim() || null : null;
      const catEn = iCatEn >= 0 ? (r[iCatEn] ?? '').trim() || null : null;
      const catAr = iCatAr >= 0 ? (r[iCatAr] ?? '').trim() || null : null;
      const availabilityStatus =
        iAvailability >= 0 ? (parseAvailabilityStatus(r[iAvailability]) ?? null) : undefined;

      // EÅŸleÅŸtirme `code` ile yapÄ±lÄ±rsa seri kodlu Ã¼rÃ¼nler Ã§akÄ±ÅŸÄ±r (105 Ã¼rÃ¼nÃ¼n
      // kodu `PVC`); bu satÄ±rÄ±n adÄ±nÄ± ve kategorisini de eÅŸleÅŸtirmeye katÄ±yoruz.
      const existingId = existingMap.get(`${code}\u0000${cat}\u0000${name}`);
      if (existingId) {
        updated++;
        if (!dryRun) {
          const updateSet: Record<string, unknown> = {
            name,
            cat,
            face,
            img,
            isActive,
            nameEn,
            nameAr,
            catEn,
            catAr,
            updatedAt: new Date(),
          };
          if (availabilityStatus !== undefined) updateSet.availabilityStatus = availabilityStatus;
          await tx.update(products).set(updateSet).where(eq(products.id, existingId));
        }
      } else {
        created++;
        if (!dryRun) {
          await tx.insert(products).values({
            code,
            name,
            cat,
            face,
            img,
            isActive,
            nameEn,
            nameAr,
            catEn,
            catAr,
            ...(availabilityStatus !== undefined ? { availabilityStatus } : {}),
          });
        }
      }
    }
  });

  if (!dryRun) {
    await logActivity(
      admin,
      'update',
      'product',
      undefined,
      `CSV iÃ§e aktarma: ${created} yeni, ${updated} gÃ¼ncelleme`,
    );
    await flushSiteCaches();
  }
  return { ok: true, created, updated };
}

/* ---------------- Kampanyalar ---------------- */

export interface CampaignInput {
  id?: string;
  title: string;
  description: string;
  imageUrl: string;
  linkUrl: string;
  linkLabel: string;
  sortOrder: number;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  titleEn?: string;
  titleAr?: string;
  descriptionEn?: string;
  descriptionAr?: string;
  linkLabelEn?: string;
  linkLabelAr?: string;
}

export async function saveCampaign(
  input: CampaignInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz kampanya kimliÄŸi.' };

  const title = trimStr(input.title, 200);
  if (!title) return { ok: false, error: 'BaÅŸlÄ±k zorunludur.' };

  const imageInput = trimStr(input.imageUrl, 2048);
  const startsAt = input.startsAt ? new Date(input.startsAt) : null;
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  const payload = {
    title,
    description: optStr(input.description, 2000),
    imageUrl: imageInput
      ? (toObjectKey(imageInput) ?? (/^(https?:\/\/|\/)/i.test(imageInput) ? imageInput : null))
      : null,
    linkUrl: safeHref(input.linkUrl) || null,
    linkLabel: trimStr(input.linkLabel, 80) || 'Ä°ncele',
    sortOrder: safeSortOrder(input.sortOrder),
    isActive: !!input.isActive,
    startsAt: startsAt && !Number.isNaN(startsAt.getTime()) ? startsAt : null,
    endsAt: endsAt && !Number.isNaN(endsAt.getTime()) ? endsAt : null,
    titleEn: optStr(input.titleEn, 200),
    titleAr: optStr(input.titleAr, 200),
    descriptionEn: optStr(input.descriptionEn, 2000),
    descriptionAr: optStr(input.descriptionAr, 2000),
    linkLabelEn: optStr(input.linkLabelEn, 80),
    linkLabelAr: optStr(input.linkLabelAr, 80),
  };

  if (id) {
    await db.update(campaigns).set(payload).where(eq(campaigns.id, id));
    await logActivity(admin, 'update', 'campaign', id, `Kampanya gÃ¼ncellendi: ${title}`);
    await flushSiteCaches();
    return { ok: true, id };
  }

  const inserted = await db.insert(campaigns).values(payload).returning({ id: campaigns.id });
  await logActivity(admin, 'create', 'campaign', inserted[0]?.id, `Kampanya eklendi: ${title}`);
  await flushSiteCaches();
  return { ok: true, id: inserted[0]?.id };
}

export async function deleteCampaign(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz kampanya kimliÄŸi.' };

  const prev = await db
    .select({ imageUrl: campaigns.imageUrl, title: campaigns.title })
    .from(campaigns)
    .where(eq(campaigns.id, id))
    .limit(1);
  await db.delete(campaigns).where(eq(campaigns.id, id));

  const url = prev[0]?.imageUrl;
  const key = url ? toObjectKey(url) : null;
  if (key) await deleteObject(key);
  await logActivity(admin, 'delete', 'campaign', id, `Kampanya silindi: ${prev[0]?.title ?? id}`);
  await flushSiteCaches();
  return { ok: true };
}

/* ---------------- Kataloglar ---------------- */

export interface CatalogInput {
  id?: string;
  slug: string;
  title: string;
  description: string;
  year: number;
  cover: string;
  pdfUrl: string;
  pageCount: number;
  sortOrder: number;
  isActive: boolean;
  titleEn?: string;
  titleAr?: string;
  descriptionEn?: string;
  descriptionAr?: string;
}

function slugifyCatalog(value: string): string {
  return slugify(value);
}

export async function saveCatalog(
  input: CatalogInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz katalog kimliÄŸi.' };

  const title = trimStr(input.title, 200);
  if (!title) return { ok: false, error: 'BaÅŸlÄ±k zorunludur.' };
  const slug = trimStr(input.slug, 200) || slugifyCatalog(title) || crypto.randomUUID();

  const coverInput = trimStr(input.cover, 2048);
  const pdfInput = trimStr(input.pdfUrl, 2048);
  const payload = {
    slug,
    title,
    description: optStr(input.description, 4000),
    year:
      Number.isFinite(Number(input.year)) && Number(input.year) > 0
        ? Math.trunc(Number(input.year))
        : null,
    cover: coverInput
      ? (toObjectKey(coverInput) ?? (/^(https?:\/\/|\/)/i.test(coverInput) ? coverInput : null))
      : null,
    pdfUrl: pdfInput
      ? (toObjectKey(pdfInput) ?? (/^(https?:\/\/|\/)/i.test(pdfInput) ? pdfInput : null))
      : null,
    pageCount:
      Number.isFinite(Number(input.pageCount)) && Number(input.pageCount) > 0
        ? Math.trunc(Number(input.pageCount))
        : null,
    sortOrder: safeSortOrder(input.sortOrder),
    isActive: !!input.isActive,
    titleEn: optStr(input.titleEn, 200),
    titleAr: optStr(input.titleAr, 200),
    descriptionEn: optStr(input.descriptionEn, 4000),
    descriptionAr: optStr(input.descriptionAr, 4000),
  };

  if (id) {
    await db.update(catalogs).set(payload).where(eq(catalogs.id, id));
    await logActivity(admin, 'update', 'catalog', id, `Katalog gÃ¼ncellendi: ${title}`);
    await flushSiteCaches();
    return { ok: true, id };
  }

  const inserted = await db.insert(catalogs).values(payload).returning({ id: catalogs.id });
  await logActivity(admin, 'create', 'catalog', inserted[0]?.id, `Katalog eklendi: ${title}`);
  await flushSiteCaches();
  return { ok: true, id: inserted[0]?.id };
}

export async function deleteCatalog(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz katalog kimliÄŸi.' };

  const prev = await db
    .select({ cover: catalogs.cover, pdfUrl: catalogs.pdfUrl, title: catalogs.title })
    .from(catalogs)
    .where(eq(catalogs.id, id))
    .limit(1);
  await db.delete(catalogs).where(eq(catalogs.id, id));

  for (const url of [prev[0]?.cover, prev[0]?.pdfUrl]) {
    const key = url ? toObjectKey(url) : null;
    if (key) await deleteObject(key);
  }
  await logActivity(admin, 'delete', 'catalog', id, `Katalog silindi: ${prev[0]?.title ?? id}`);
  await flushSiteCaches();
  return { ok: true };
}

/* ---------------- Kategoriler ---------------- */

export interface CategoryInput {
  id?: string;
  slug: string;
  name: string;
  nameEn?: string;
  nameAr?: string;
  description: string;
  descriptionEn?: string;
  descriptionAr?: string;
  shortDescription?: string;
  shortDescriptionEn?: string;
  shortDescriptionAr?: string;
  thumbnail: string;
  heroImage: string;
  featured: boolean;
  sortOrder: number;
  isActive: boolean;
  seoTitle?: string;
  seoDescription?: string;
}

export async function saveCategory(
  input: CategoryInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz kategori kimliÄŸi.' };

  const name = trimStr(input.name, 200);
  if (!name) return { ok: false, error: 'Ad zorunludur.' };
  const slug = trimStr(input.slug, 200) || slugify(name) || crypto.randomUUID();
  const thumb = trimStr(input.thumbnail, 2048);
  const hero = trimStr(input.heroImage, 2048);

  const payload = {
    slug,
    name,
    nameEn: optStr(input.nameEn, 200),
    nameAr: optStr(input.nameAr, 200),
    description: optStr(input.description, 4000),
    descriptionEn: optStr(input.descriptionEn, 4000),
    descriptionAr: optStr(input.descriptionAr, 4000),
    shortDescription: optStr(input.shortDescription, 1000),
    shortDescriptionEn: optStr(input.shortDescriptionEn, 1000),
    shortDescriptionAr: optStr(input.shortDescriptionAr, 1000),
    thumbnail: thumb
      ? (toObjectKey(thumb) ?? (/^(https?:\/\/|\/)/i.test(thumb) ? thumb : null))
      : null,
    heroImage: hero ? (toObjectKey(hero) ?? (/^(https?:\/\/|\/)/i.test(hero) ? hero : null)) : null,
    featured: !!input.featured,
    sortOrder: safeSortOrder(input.sortOrder),
    isActive: !!input.isActive,
    seoTitle: optStr(input.seoTitle, 200),
    seoDescription: optStr(input.seoDescription, 500),
  };

  if (id) {
    await db.update(categories).set(payload).where(eq(categories.id, id));
    await logActivity(admin, 'update', 'category', id, `Kategori gÃ¼ncellendi: ${name}`);
    await flushSiteCaches();
    return { ok: true, id };
  }

  const inserted = await db.insert(categories).values(payload).returning({ id: categories.id });
  await logActivity(admin, 'create', 'category', inserted[0]?.id, `Kategori eklendi: ${name}`);
  await flushSiteCaches();
  return { ok: true, id: inserted[0]?.id };
}

export type DeleteCategoryMode = 'block' | 'cascade' | 'deactivate';

export interface DeleteCategoryResult {
  ok: boolean;
  error?: string;
  /** EngellendiÄŸinde/uyarÄ±da baÄŸlÄ± Ã¼rÃ¼n sayÄ±sÄ±. */
  productCount?: number;
  /** KullanÄ±cÄ±ya gÃ¶sterilecek Ã¶rnek Ã¼rÃ¼n adlarÄ±. */
  samples?: string[];
}

interface CategoryProductRow {
  id: string;
  name: string | null;
  code: string | null;
  cat: string | null;
  img: string | null;
}

/**
 * Bir kategoriye baÄŸlÄ± Ã¼rÃ¼nleri aynÄ± normalizasyonla bulur.
 *
 * `products.cat` dÃ¼z metin ve aynÄ± kategoriyi farklÄ± yazÄ±mlarla tutuyor
 * ("PVC KENAR", "MDF LAM"/"MDFLAM"). `fetchCategories()` ile aynÄ±
 * `categorySlugOf()` kullanÄ±lÄ±r; aksi halde burada 0 bulunan kategori
 * vitrinden kaybolmaz.
 */
async function findProductsInCategory(slug: string): Promise<CategoryProductRow[]> {
  const db = getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      code: products.code,
      cat: products.cat,
      img: products.img,
    })
    .from(products);
  return rows
    .filter((p) => categorySlugOf(p.cat ?? '') === slug)
    .map((p) => ({ id: String(p.id), name: p.name, code: p.code, cat: p.cat, img: p.img }));
}

/**
 * Kategori siler.
 *
 * - `block`: baÄŸlÄ± Ã¼rÃ¼n varsa silmez, sayÄ± ve Ã¶rnekleri dÃ¶ndÃ¼rÃ¼r (varsayÄ±lan).
 * - `cascade`: Ã¶nce baÄŸlÄ± Ã¼rÃ¼nleri (ve gÃ¶rsellerini) siler, sonra kategoriyi.
 * - `deactivate`: Ã¼rÃ¼nlere dokunmaz, kategoriyi pasifleÅŸtirir; vitrinden
 *   Ã§Ä±kar ama veri ve geÃ§miÅŸ teklifler korunur.
 *
 * Ã–nceden kategori satÄ±rÄ± silinip Ã¼rÃ¼nler `cat` metniyle baÅŸÄ±boÅŸ bÄ±rakÄ±lÄ±yordu;
 * `fetchCategories()` listeyi Ã¼rÃ¼nlerden tÃ¼rettiÄŸi iÃ§in kategori "silinince"
 * geri doÄŸuyordu.
 */
export async function deleteCategory(
  id: string,
  mode: DeleteCategoryMode = 'block',
): Promise<DeleteCategoryResult> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz kategori kimliÄŸi.' };
  if (mode !== 'block' && mode !== 'cascade' && mode !== 'deactivate') {
    return { ok: false, error: 'GeÃ§ersiz silme modu.' };
  }

  const prev = await db
    .select({
      thumbnail: categories.thumbnail,
      heroImage: categories.heroImage,
      name: categories.name,
      slug: categories.slug,
    })
    .from(categories)
    .where(eq(categories.id, id))
    .limit(1);

  const row = prev[0];
  if (!row) return { ok: false, error: 'Kategori bulunamadÄ±.' };

  const name = row.name ?? '';
  const slug = row.slug || categorySlugOf(name);
  const linked = await findProductsInCategory(slug);
  const count = linked.length;
  const samples = linked
    .slice(0, 3)
    .map((p) => `${p.name ?? 'â€”'}${p.code ? ` (${p.code})` : ''}`);

  if (mode === 'block' && count > 0) {
    return {
      ok: false,
      error: `"${name}" kategorisinde ${count} Ã¼rÃ¼n var. Kategoriyi silmek iÃ§in Ã¼rÃ¼nleri silin veya kategoriyi pasifleÅŸtirin.`,
      productCount: count,
      samples,
    };
  }

  if (mode === 'cascade' && count > 0) {
    const ids = linked.map((p) => p.id);
    await db.delete(products).where(inArray(products.id, ids));
    for (const p of linked) {
      const key = p.img ? toObjectKey(p.img) : null;
      if (key) await deleteObject(key);
    }
    await logActivity(
      admin,
      'delete',
      'category',
      id,
      `${count} Ã¼rÃ¼n silindi, kategori silindi: ${name}`,
    );
  }

  if (mode === 'deactivate') {
    await db.update(categories).set({ isActive: false }).where(eq(categories.id, id));
    await logActivity(
      admin,
      'update',
      'category',
      id,
      `Kategori pasifleÅŸtirildi (${count} Ã¼rÃ¼n korundu): ${name}`,
    );
    await flushSiteCaches();
    return { ok: true, productCount: count, samples };
  }

  await db.delete(categories).where(eq(categories.id, id));

  for (const url of [row.thumbnail, row.heroImage]) {
    const key = url ? toObjectKey(url) : null;
    if (key) await deleteObject(key);
  }
  if (mode !== 'cascade') {
    await logActivity(admin, 'delete', 'category', id, `Kategori silindi: ${name}`);
  }
  await flushSiteCaches();
  return { ok: true, productCount: count };
}

/* ---------------- Markalar / Bayilikler ---------------- */

export interface BrandInput {
  id?: string;
  name: string;
  logo: string;
  url: string;
  category: string;
  categoryEn?: string;
  categoryAr?: string;
  description?: string;
  sortOrder: number;
  isActive: boolean;
}

export async function saveBrand(
  input: BrandInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz marka kimliÄŸi.' };

  const name = trimStr(input.name, 200);
  if (!name) return { ok: false, error: 'Ad zorunludur.' };
  const logo = trimStr(input.logo, 2048);

  const payload = {
    name,
    logo: logo ? (toObjectKey(logo) ?? (/^(https?:\/\/|\/)/i.test(logo) ? logo : null)) : null,
    url: safeHref(input.url) || null,
    category: optStr(input.category, 200),
    categoryEn: optStr(input.categoryEn, 200),
    categoryAr: optStr(input.categoryAr, 200),
    description: optStr(input.description, 2000),
    sortOrder: safeSortOrder(input.sortOrder),
    isActive: !!input.isActive,
  };

  if (id) {
    await db.update(brands).set(payload).where(eq(brands.id, id));
    await logActivity(admin, 'update', 'brand', id, `Marka gÃ¼ncellendi: ${name}`);
    await flushSiteCaches();
    return { ok: true, id };
  }

  const inserted = await db.insert(brands).values(payload).returning({ id: brands.id });
  await logActivity(admin, 'create', 'brand', inserted[0]?.id, `Marka eklendi: ${name}`);
  await flushSiteCaches();
  return { ok: true, id: inserted[0]?.id };
}

export async function deleteBrand(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz marka kimliÄŸi.' };

  const prev = await db
    .select({ logo: brands.logo, name: brands.name })
    .from(brands)
    .where(eq(brands.id, id))
    .limit(1);
  await db.delete(brands).where(eq(brands.id, id));

  const key = prev[0]?.logo ? toObjectKey(prev[0].logo) : null;
  if (key) await deleteObject(key);
  await logActivity(admin, 'delete', 'brand', id, `Marka silindi: ${prev[0]?.name ?? id}`);
  await flushSiteCaches();
  return { ok: true };
}

/* ---------------- Ä°Ã§erik ---------------- */
export interface ContentBlockInput {
  key: string;
  title: string;
  subtitle: string;
  body: string;
  isActive: boolean;
  titleEn?: string;
  titleAr?: string;
  subtitleEn?: string;
  subtitleAr?: string;
  bodyEn?: string;
  bodyAr?: string;
}

export async function saveContentBlock(
  input: ContentBlockInput,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const key = trimStr(input.key, 100);
  if (!key) return { ok: false, error: 'Blok anahtarÄ± zorunludur.' };
  if (!/^[a-z0-9_.:-]{1,100}$/i.test(key)) return { ok: false, error: 'GeÃ§ersiz blok anahtarÄ±.' };

  const values = {
    key,
    title: optStr(input.title, 500),
    subtitle: optStr(input.subtitle, 500),
    body: optStr(input.body, 20000),
    isActive: !!input.isActive,
    titleEn: optStr(input.titleEn, 500),
    titleAr: optStr(input.titleAr, 500),
    subtitleEn: optStr(input.subtitleEn, 500),
    subtitleAr: optStr(input.subtitleAr, 500),
    bodyEn: optStr(input.bodyEn, 20000),
    bodyAr: optStr(input.bodyAr, 20000),
  };

  await db
    .insert(contentBlocks)
    .values({ ...values, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: contentBlocks.key,
      set: { ...values, updatedAt: new Date() },
    });

  await logActivity(admin, 'update', 'content', key, `Ä°Ã§erik bloÄŸu gÃ¼ncellendi: ${key}`);
  await flushSiteCaches();
  return { ok: true };
}

export interface ContentItemInput {
  id?: string;
  blockKey: string;
  title: string;
  description: string;
  imageUrl: string;
  linkUrl: string;
  tag: string;
  sortOrder: number;
  isActive: boolean;
  titleEn?: string;
  titleAr?: string;
  descriptionEn?: string;
  descriptionAr?: string;
  tagEn?: string;
  tagAr?: string;
}

export async function saveContentItem(
  input: ContentItemInput,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
  if (id && !isUuid(id)) return { ok: false, error: 'GeÃ§ersiz iÃ§erik kimliÄŸi.' };

  const blockKey = trimStr(input.blockKey, 100);
  if (!blockKey) return { ok: false, error: 'Blok anahtarÄ± zorunludur.' };

  const imageInput = trimStr(input.imageUrl, 2048);
  const payload = {
    blockKey,
    title: optStr(input.title, 500),
    description: optStr(input.description, 10000),
    imageUrl: imageInput
      ? (toObjectKey(imageInput) ?? (/^(https?:\/\/|\/)/i.test(imageInput) ? imageInput : null))
      : null,
    linkUrl: safeHref(input.linkUrl) || null,
    tag: optStr(input.tag, 120),
    sortOrder: safeSortOrder(input.sortOrder),
    isActive: !!input.isActive,
    titleEn: optStr(input.titleEn, 500),
    titleAr: optStr(input.titleAr, 500),
    descriptionEn: optStr(input.descriptionEn, 10000),
    descriptionAr: optStr(input.descriptionAr, 10000),
    tagEn: optStr(input.tagEn, 120),
    tagAr: optStr(input.tagAr, 120),
  };

  if (id) {
    await db.update(contentItems).set(payload).where(eq(contentItems.id, id));
  } else {
    await db.insert(contentItems).values(payload);
  }

  await logActivity(
    admin,
    'update',
    'content',
    blockKey,
    `Ä°Ã§erik Ã¶ÄŸesi kaydedildi (${blockKey})`,
  );
  await flushSiteCaches();
  return { ok: true };
}

export async function deleteContentItem(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz iÃ§erik kimliÄŸi.' };

  const prev = await db
    .select({ imageUrl: contentItems.imageUrl })
    .from(contentItems)
    .where(eq(contentItems.id, id))
    .limit(1);
  await db.delete(contentItems).where(eq(contentItems.id, id));

  const url = prev[0]?.imageUrl;
  const key = url ? toObjectKey(url) : null;
  if (key) await deleteObject(key);
  await logActivity(admin, 'delete', 'content', id, 'Ä°Ã§erik Ã¶ÄŸesi silindi');
  await flushSiteCaches();
  return { ok: true };
}

/* ---------------- HakkÄ±mÄ±zda iÃ§eriÄŸi (yapÄ±landÄ±rÄ±lmÄ±ÅŸ) ---------------- */

export interface AboutStatInput {
  value: string;
  label: string;
  labelEn?: string;
  labelAr?: string;
}
export interface AboutValueInput {
  title: string;
  text: string;
  titleEn?: string;
  titleAr?: string;
  textEn?: string;
  textAr?: string;
}
export interface AboutMilestoneInput {
  year: string;
  title: string;
  text: string;
  titleEn?: string;
  titleAr?: string;
  textEn?: string;
  textAr?: string;
}
export interface AboutInput {
  stats: AboutStatInput[];
  values: AboutValueInput[];
  timeline: AboutMilestoneInput[];
}

/** HakkÄ±mÄ±zda iÃ§eriÄŸini (istatistik/deÄŸer/zaman Ã§izelgesi) topluca kaydeder. */
export async function saveAboutContent(
  input: AboutInput,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };

  const KEY = 'about';

  // Mevcut about Ã¶ÄŸelerini deÄŸiÅŸtir.
  const rows: (typeof contentItems.$inferInsert)[] = [];
  let order = 0;

  for (const s of (Array.isArray(input.stats) ? input.stats : []).slice(0, 30)) {
    const value = trimStr(s?.value, 120);
    const label = trimStr(s?.label, 240);
    if (!value && !label) continue;
    rows.push({
      blockKey: KEY,
      tag: 'stat',
      title: value || null,
      description: label || null,
      titleEn: value || null,
      titleAr: value || null,
      descriptionEn: optStr(s?.labelEn, 240),
      descriptionAr: optStr(s?.labelAr, 240),
      sortOrder: order++,
      isActive: true,
    });
  }
  for (const v of (Array.isArray(input.values) ? input.values : []).slice(0, 30)) {
    const title = trimStr(v?.title, 200);
    const text = trimStr(v?.text, 2000);
    if (!title && !text) continue;
    rows.push({
      blockKey: KEY,
      tag: 'value',
      title: title || null,
      description: text || null,
      titleEn: optStr(v?.titleEn, 200),
      titleAr: optStr(v?.titleAr, 200),
      descriptionEn: optStr(v?.textEn, 2000),
      descriptionAr: optStr(v?.textAr, 2000),
      sortOrder: order++,
      isActive: true,
    });
  }
  for (const m of (Array.isArray(input.timeline) ? input.timeline : []).slice(0, 50)) {
    const year = trimStr(m?.year, 40);
    const title = trimStr(m?.title, 200);
    const text = trimStr(m?.text, 2000);
    if (!year && !title) continue;
    rows.push({
      blockKey: KEY,
      tag: 'timeline',
      title: year || null,
      description: title || null,
      linkUrl: text || null,
      titleEn: year || null,
      titleAr: year || null,
      descriptionEn: optStr(m?.titleEn, 200),
      descriptionAr: optStr(m?.titleAr, 200),
      tagEn: optStr(m?.textEn, 2000),
      tagAr: optStr(m?.textAr, 2000),
      sortOrder: order++,
      isActive: true,
    });
  }

  // Blok + Ã¶ÄŸe deÄŸiÅŸimini tek transaction'da yap (kÄ±smi hata veri kaybÄ± yaratmasÄ±n).
  await db.transaction(async (tx) => {
    await tx
      .insert(contentBlocks)
      .values({ key: KEY, title: 'HakkÄ±mÄ±zda', isActive: true, updatedAt: new Date() })
      .onConflictDoNothing({ target: contentBlocks.key });
    await tx.delete(contentItems).where(eq(contentItems.blockKey, KEY));
    if (rows.length > 0) await tx.insert(contentItems).values(rows);
  });

  await logActivity(admin, 'update', 'content', KEY, 'HakkÄ±mÄ±zda iÃ§eriÄŸi gÃ¼ncellendi');
  await flushSiteCaches();
  return { ok: true };
}

/* ---------------- Toplu Ã§eviri ---------------- */

export type TranslationKind = 'product' | 'category' | 'campaign' | 'catalog' | 'content';

export interface TranslationUpdate {
  kind: TranslationKind;
  id: string;
  fields: Record<string, string>;
}

/** Toplu Ã§eviri aracÄ±ndan tek bir kaydÄ±n Ã§eviri alanlarÄ±nÄ± gÃ¼nceller. */
export async function saveTranslations(
  updates: TranslationUpdate[],
): Promise<{ ok: boolean; saved: number; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, saved: 0, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!Array.isArray(updates)) return { ok: false, saved: 0, error: 'GeÃ§ersiz veri.' };

  const tables = {
    product: products,
    category: categories,
    campaign: campaigns,
    catalog: catalogs,
    content: contentItems,
  } as const;
  const allowed: Record<TranslationKind, string[]> = {
    product: ['nameEn', 'nameAr', 'catEn', 'catAr'],
    category: ['nameEn', 'nameAr'],
    campaign: ['titleEn', 'titleAr'],
    catalog: ['titleEn', 'titleAr'],
    content: ['titleEn', 'titleAr'],
  };

  let saved = 0;
  for (const u of updates.slice(0, 500)) {
    if (!u || !(u.kind in tables) || !isUuid(u.id)) continue;
    const kind = u.kind as TranslationKind;
    const table = tables[kind];
    const fields = u.fields && typeof u.fields === 'object' ? u.fields : {};
    const set: Record<string, string | null> = {};
    for (const field of allowed[kind]) {
      if (field in fields) {
        set[field] = trimStr((fields as Record<string, unknown>)[field], 2000) || null;
      }
    }
    if (Object.keys(set).length === 0) continue;
    try {
      await db.update(table).set(set).where(eq(table.id, u.id));
      saved++;
    } catch {
      // tek kayÄ±t hatasÄ± akÄ±ÅŸÄ± bozmasÄ±n
    }
  }

  await logActivity(
    admin,
    'update',
    'translation',
    undefined,
    `Toplu Ã§eviri: ${saved} kayÄ±t gÃ¼ncellendi`,
  );
  await flushSiteCaches();
  return { ok: true, saved };
}

/* ---------------- Teklif talepleri ---------------- */

export async function deleteQuoteRequest(id: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireOwner();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz talep kimliÄŸi.' };

  await db.delete(quoteRequests).where(eq(quoteRequests.id, id));
  await logActivity(admin, 'delete', 'quote', id, 'Teklif talebi silindi');
  revalidatePath('/admin/teklifler');
  return { ok: true };
}

export async function updateQuoteStatus(
  id: string,
  status: QuoteStatus,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz talep kimliÄŸi.' };
  if (!isQuoteStatus(status)) return { ok: false, error: 'GeÃ§ersiz durum.' };

  await db
    .update(quoteRequests)
    .set({ status, updatedAt: new Date() })
    .where(eq(quoteRequests.id, id));
  await logActivity(admin, 'update', 'quote', id, `Teklif durumu: ${status}`);
  revalidatePath('/admin/teklifler');
  return { ok: true };
}

export async function updateQuoteNote(
  id: string,
  internalNote: string,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdminUser();
  const db = getDb();
  if (!db) return { ok: false, error: 'VeritabanÄ± baÄŸlantÄ±sÄ± yok.' };
  if (!isUuid(id)) return { ok: false, error: 'GeÃ§ersiz talep kimliÄŸi.' };

  await db
    .update(quoteRequests)
    .set({ internalNote: optStr(internalNote, 5000), updatedAt: new Date() })
    .where(eq(quoteRequests.id, id));
  await logActivity(admin, 'update', 'quote', id, 'Teklif dahili notu gÃ¼ncellendi');
  revalidatePath('/admin/teklifler');
  return { ok: true };
}
