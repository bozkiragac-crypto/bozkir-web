import { and, count, eq, gte, isNotNull, or, sql } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { quoteRequests } from '@/lib/db/schema';
import { envPositiveInt } from '@/lib/ratelimit';

/**
 * Teklif formu kötüye kullanım sınırları (env ile ayarlanabilir).
 * Amaç: XFF spoof'undan bağımsız olarak DB'nin spam ile doldurulmasını
 * durdurmak (kişi başı + IP başı + global devre kesici + tekrar bastırma + ek kotası).
 */
export const QUOTE_LIMITS = {
  /** Aynı e-posta VEYA telefonun saatlik kabul edilen talep sayısı. */
  perContactPerHour: envPositiveInt('QUOTE_PER_CONTACT_PER_HOUR', 3),
  /** Aynı IP'nin saatlik kabul edilen talep sayısı (tek anahtarla global kota tüketimini önler). */
  perIpPerHour: envPositiveInt('QUOTE_PER_IP_PER_HOUR', 6),
  /** Tüm site genelinde saatlik üst sınır. */
  globalPerHour: envPositiveInt('QUOTE_GLOBAL_PER_HOUR', 30),
  /** Tüm site genelinde günlük üst sınır. */
  globalPerDay: envPositiveInt('QUOTE_GLOBAL_PER_DAY', 200),
  /** Aynı kişi + aynı not bu süre içinde tekrar gelirse insert edilmez. */
  dedupeMinutes: envPositiveInt('QUOTE_DEDUPE_MINUTES', 10, 24 * 60),
  /** Günlük depolanacak en fazla ek dosya sayısı (depolama şişmesini önler). */
  attachDailyCount: envPositiveInt('QUOTE_ATTACH_DAILY_COUNT', 100, 1_000_000),
};

export type QuoteGuardResult =
  | { action: 'allow' }
  | { action: 'duplicate' }
  | { action: 'limit'; reason: 'contact' | 'ip' | 'hour' | 'day'; count: number };

const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX_KEYS = 5000;
const ipHits = new Map<string, number[]>();

function pruneIpHits(ip: string, now: number): number[] {
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  if (hits.length === 0) ipHits.delete(ip);
  else ipHits.set(ip, hits);
  return hits;
}

function ipQuotaExceeded(ip: string, now: number): boolean {
  if (!ip || ip === 'unknown' || QUOTE_LIMITS.perIpPerHour <= 0) return false;
  const hits = pruneIpHits(ip, now);
  return hits.length >= QUOTE_LIMITS.perIpPerHour;
}

function recordIp(ip: string, now: number): void {
  if (!ip || ip === 'unknown' || QUOTE_LIMITS.perIpPerHour <= 0) return;
  const hits = [...pruneIpHits(ip, now), now];
  if (ipHits.size >= IP_MAX_KEYS && !ipHits.has(ip)) {
    const oldest = ipHits.keys().next().value;
    if (oldest) ipHits.delete(oldest);
  }
  ipHits.set(ip, hits);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Kişi/IP/global limitleri ve tekrar gönderimi DB + süreç içi kota ile kontrol eder. */
export async function checkQuoteGuard(input: {
  email: string;
  phone: string;
  note: string;
  ip?: string;
}): Promise<QuoteGuardResult> {
  const db = getDb();
  if (!db) return { action: 'allow' };

  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60 * 1000);
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000);
  const dedupeAgo = new Date(now - QUOTE_LIMITS.dedupeMinutes * 60 * 1000);

  const email = normalizeEmail(input.email);
  const phone = input.phone.trim();
  const note = input.note.trim();

  const [contactRow, hourRow, dayRow, dupRow] = await Promise.all([
    db
      .select({ value: count() })
      .from(quoteRequests)
      .where(
        and(
          gte(quoteRequests.createdAt, hourAgo),
          or(sql`lower(${quoteRequests.email}) = ${email}`, eq(quoteRequests.phone, phone)),
        ),
      ),
    db.select({ value: count() }).from(quoteRequests).where(gte(quoteRequests.createdAt, hourAgo)),
    db.select({ value: count() }).from(quoteRequests).where(gte(quoteRequests.createdAt, dayAgo)),
    db
      .select({ value: count() })
      .from(quoteRequests)
      .where(
        and(
          gte(quoteRequests.createdAt, dedupeAgo),
          sql`lower(${quoteRequests.email}) = ${email}`,
          eq(quoteRequests.phone, phone),
          sql`coalesce(${quoteRequests.note}, '') = ${note}`,
        ),
      ),
  ]);

  const contact = Number(contactRow[0]?.value ?? 0);
  const hour = Number(hourRow[0]?.value ?? 0);
  const day = Number(dayRow[0]?.value ?? 0);
  const dup = Number(dupRow[0]?.value ?? 0);

  // Tekrar gönderim: sessizce başarı dönülür, DB'ye yazılmaz.
  if (dup > 0) return { action: 'duplicate' };

  if (QUOTE_LIMITS.perContactPerHour > 0 && contact >= QUOTE_LIMITS.perContactPerHour) {
    return { action: 'limit', reason: 'contact', count: contact };
  }
  // IP kotası global sayaçtan önce uygulanır: tek bir anahtarın (IP/kişi)
  // global kotayı tüketip diğer ziyaretçileri engellemesini önler.
  const ip = input.ip?.trim() ?? '';
  if (ipQuotaExceeded(ip, now)) {
    return { action: 'limit', reason: 'ip', count: QUOTE_LIMITS.perIpPerHour };
  }
  if (QUOTE_LIMITS.globalPerHour > 0 && hour >= QUOTE_LIMITS.globalPerHour) {
    return { action: 'limit', reason: 'hour', count: hour };
  }
  if (QUOTE_LIMITS.globalPerDay > 0 && day >= QUOTE_LIMITS.globalPerDay) {
    return { action: 'limit', reason: 'day', count: day };
  }
  recordIp(ip, now);
  return { action: 'allow' };
}

/** Günlük ek dosya kotası doldu mu? Dolduysa ek depoya yazılmaz. */
export async function attachmentQuotaReached(): Promise<boolean> {
  const db = getDb();
  if (!db || QUOTE_LIMITS.attachDailyCount <= 0) return false;
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ value: count() })
    .from(quoteRequests)
    .where(and(gte(quoteRequests.createdAt, dayAgo), isNotNull(quoteRequests.attachmentKey)));
  return Number(row?.value ?? 0) >= QUOTE_LIMITS.attachDailyCount;
}
