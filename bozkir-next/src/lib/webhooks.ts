import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { getSiteSettings } from '@/lib/data/settings';

export interface WebhookEvent {
  event: string;
  data: Record<string, unknown>;
}

export interface WebhookTarget {
  address: string;
  family: number;
}

/** İki onaltılık IPv6 hextet'ini noktalı IPv4'e çevirir. */
function hexPairToIpv4(hi: string, lo: string): string {
  const h = Number.parseInt(hi, 16);
  const l = Number.parseInt(lo, 16);
  return `${(h >> 8) & 0xff}.${h & 0xff}.${(l >> 8) & 0xff}.${l & 0xff}`;
}

/** Özel/ayrılmış IPv4/IPv6 adreslerini reddeder (SSRF guard). */
export function isDisallowedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const [a, b, c] = ip.split('.').map(Number) as [number, number, number, number];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fc') || v.startsWith('fd')) return true; // unique local
    if (/^fe[89ab]/.test(v)) return true; // link-local fe80::/10
    const mappedDotted = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mappedDotted) return isDisallowedIp(mappedDotted[1]!);
    const mappedHex = /::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
    if (mappedHex) return isDisallowedIp(hexPairToIpv4(mappedHex[1]!, mappedHex[2]!));
    return false;
  }
  return false;
}

/**
 * Özel/ayrılmış adresleri (SSRF guard) reddeder.
 *
 * Ondalık ve onaltılık tam sayı IP gösterimleri `isIP` tarafından tanınmaz;
 * tarayıcı/çözümleyici bunları IPv4'e çevirebildiği için ayrıca reddedilir.
 */
export function isDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  if (h === 'metadata.google.internal') return true;
  if (/^\d+$/.test(h)) return true; // ondalık tam sayı IP (ör. 2130706433)
  if (/^0x[0-9a-f]+$/i.test(h)) return true; // onaltılık tam sayı IP
  if (isIP(h)) return isDisallowedIp(h);
  return false;
}

function webhookUrlAllowed(parsed: URL): boolean {
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (isDisallowedHost(parsed.hostname)) return false;
  return true;
}

/**
 * Ana bilgisayarı bir kez çözümler ve teslimde kullanılacak IP'yi sabitler.
 * Çözümlemede tek bir özel adres bile varsa tamamen reddeder (DNS rebinding).
 */
export async function resolveWebhookTarget(hostname: string): Promise<WebhookTarget | null> {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const direct = isIP(h);
  if (direct !== 0) {
    return isDisallowedIp(h) ? null : { address: h, family: direct };
  }
  try {
    const addrs = await Promise.race([
      lookup(h, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('dns timeout')), 3000)),
    ]);
    if (addrs.length === 0) return null;
    if (addrs.some((a) => isDisallowedIp(a.address))) return null;
    const first = addrs[0]!;
    return { address: first.address, family: first.family };
  } catch {
    return null;
  }
}

type PinnedLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string,
  family: number,
) => void;

/** İstenen ana bilgisayardan bağımsız olarak sabitlenmiş adresi döndürür. */
export function createPinnedLookup(
  address: string,
  family: number,
): (hostname: string, options: unknown, callback: PinnedLookupCallback) => void {
  return (_hostname, _options, callback) => {
    callback(null, address, family);
  };
}

/** Webhook URL'sini kayıt/teslim öncesi doğrular. */
export async function validateWebhookUrl(value: string): Promise<string | null> {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Webhook URL geçersiz.';
  }
  if (!webhookUrlAllowed(parsed)) {
    return 'Webhook URL yalnızca herkese açık bir https:// adresi olmalıdır.';
  }
  if (!(await resolveWebhookTarget(parsed.hostname))) {
    return 'Webhook URL iç/ağ adresine çözümleniyor; güvenlik nedeniyle reddedildi.';
  }
  return null;
}

/**
 * Sabitlenmiş IP'ye HTTPS POST gönderir.
 *
 * DNS çözümlemesi `lookup` ile sabitlendiği için doğrulama ile teslim arasında
 * adres değişemez; `Host`/SNI orijinal ana bilgisayar adını korur.
 */
function postJsonPinned(
  target: URL,
  pinned: WebhookTarget,
  body: string,
  headers: Record<string, string>,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
        servername: target.hostname,
        lookup: createPinnedLookup(pinned.address, pinned.family) as never,
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const code = res.statusCode ?? 0;
          if (code >= 200 && code < 300) resolve();
          else reject(new Error(`Webhook yanıtı ${code}`));
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Webhook zaman aşımı')));
    req.end(body);
  });
}

/**
 * Genel webhook gönderimi. `site_settings.webhookUrl` tanımlıysa JSON POST atar.
 * Hata olsa bile akışı bozmaz (bildirim kaybı talebi engellemez).
 * WEBHOOK_SECRET tanımlıysa `X-Bozkir-Signature` (HMAC-SHA256) eklenir.
 */
export async function sendWebhook(event: string, data: Record<string, unknown>): Promise<void> {
  let url = '';
  try {
    const s = await getSiteSettings();
    url = s.webhookUrl?.trim() ?? '';
  } catch {
    return;
  }
  if (!url) return;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (!webhookUrlAllowed(parsed)) return;
  const pinned = await resolveWebhookTarget(parsed.hostname);
  if (!pinned) return;

  const payload: WebhookEvent = { event, data };
  const body = JSON.stringify({ ...payload, ts: new Date().toISOString() });
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const secret = process.env.WEBHOOK_SECRET;
  if (secret) {
    headers['X-Bozkir-Signature'] =
      `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  }

  try {
    await postJsonPinned(parsed, pinned, body, headers);
  } catch {
    // yok say (ağ hatası/timeout/redirect/2xx dışı yanıt)
  }
}
