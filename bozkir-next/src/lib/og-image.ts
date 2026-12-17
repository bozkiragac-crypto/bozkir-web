import sharp from 'sharp';
import { getObject, isOwnMediaPath, isOwnStorageUrl, toObjectKey } from '@/lib/storage/s3';
import { siteConfig } from '@/config/site';

const MAX_BYTES = Number(process.env.OG_IMAGE_MAX_BYTES ?? 8 * 1024 * 1024);
const TIMEOUT_MS = Number(process.env.OG_IMAGE_TIMEOUT_MS ?? 6000);

/**
 * OG görseli için yalnızca kendi medya alanımızdaki hedefleri çözer.
 * Harici adresler, protokol-göreli yollar ve ters-eğik-çizgi varyantları
 * SSRF/açık yönlendirme riski nedeniyle reddedilir.
 */
function resolveSafeImageUrl(raw: string): URL | null {
  const value = raw.trim();
  if (!value || value.startsWith('//') || value.includes('\\')) return null;
  if (/^https?:\/\//i.test(value)) {
    if (!isOwnStorageUrl(value)) return null;
    return new URL(value);
  }
  if (value.startsWith('/')) {
    if (!isOwnMediaPath(value)) return null;
    return new URL(value, siteConfig.url);
  }
  return null;
}

/**
 * Ürün görselini `ImageResponse` için JPEG data URL'e çevirir.
 *
 * Önce kendi nesne depomuzdan (MinIO/S3) anahtar ile doğrudan okur; bu,
 * OG üretiminin kendi public URL'ine HTTP ile dönmesini (Docker iç ağında
 * zaman aşımı / erişim sorunu) önler. Doğrudan okuma mümkün değilse güvenli
 * HTTP fetch'e düşer.
 *
 * Neden JPEG: Satori/next-og WebP'yi çözemiyor ("u2 is not iterable") ve
 * yüklenen tüm görseller WebP'ye dönüştürülüyor. sharp ile 1200x630 cover
 * JPEG üretilerek hem format sorunu çözülür hem görsel küçülür.
 */
export async function remoteImageToJpegDataUrl(
  url: string,
  width: number,
  height: number,
): Promise<string | null> {
  if (!url || url.startsWith('data:')) return url || null;

  const buf = await readImageBytes(url);
  if (!buf || buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null;
  try {
    const out = await sharp(Buffer.from(buf))
      .resize(width, height, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 82 })
      .toBuffer();
    return `data:image/jpeg;base64,${out.toString('base64')}`;
  } catch {
    return null;
  }
}

async function readImageBytes(raw: string): Promise<Uint8Array | null> {
  const key = toObjectKey(raw);
  if (key) {
    try {
      const obj = await getObject(key);
      if (obj.bytes.byteLength > 0) return obj.bytes;
    } catch {
      // Depodan okunamadıysa güvenli HTTP fetch'e düş.
    }
  }

  const target = resolveSafeImageUrl(raw);
  if (!target) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(target.href, {
      cache: 'no-store',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const declared = Number(res.headers?.get?.('content-length') ?? 0);
    if (declared > MAX_BYTES) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_BYTES) return null;
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
