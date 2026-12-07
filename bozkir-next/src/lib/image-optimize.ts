import sharp from 'sharp';
import { sniffKind } from './file-signature';

export interface OptimizedImage {
  buffer: Buffer;
  contentType: string;
  ext: string;
  /** Dönüşüm gerçekleşti mi? false ise orijinal format korundu. */
  converted: boolean;
}

/**
 * Yüklenen görseli optimize eder: en fazla `maxWidth` genişliğe küçültür ve
 * WebP'ye çevirir.
 *
 * Dönüşüm yalnızca sharp hata verirse atlanır. Bu durumda orijinal byte'lar
 * döner; MIME/uzantı istemcinin beyanına değil, içerik imzasına (magic bytes)
 * göre belirlenir. Böylece yanlış `Content-Type` ile saklama/servis edilmez.
 */
export async function optimizeImage(
  input: Buffer,
  originalType: string,
  maxWidth = 2000,
): Promise<OptimizedImage> {
  try {
    const image = sharp(input, { failOn: 'none' });
    const meta = await image.metadata();
    const pipeline =
      meta.width && meta.width > maxWidth
        ? image.resize({ width: maxWidth, withoutEnlargement: true })
        : image;
    const buffer = await pipeline.webp({ quality: 82 }).toBuffer();

    // Boyut avantajı yoksa bile WebP kullanılır: format talebi ve CDN tutarlılığı
    // için asıl olan bu, dosya boyutu değil.
    return { buffer, contentType: 'image/webp', ext: 'webp', converted: true };
  } catch (err) {
    // Sessizce yutmak, panelde "neden JPEG kaldı?" diye sorulmasına yol açar.
    console.error('[image-optimize] WebP dönüşümü başarısız, orijinal saklanıyor:', err);
    return fallbackImage(input, originalType);
  }
}

function fallbackImage(input: Buffer, originalType: string): OptimizedImage {
  const kind = sniffKind(input.subarray(0, 16));
  if (kind === 'jpg')
    return { buffer: input, contentType: 'image/jpeg', ext: 'jpg', converted: false };
  if (kind === 'png')
    return { buffer: input, contentType: 'image/png', ext: 'png', converted: false };
  if (kind === 'webp')
    return { buffer: input, contentType: 'image/webp', ext: 'webp', converted: false };

  const safeType = ALLOWED_FALLBACK_TYPES.has(originalType) ? originalType : 'image/jpeg';
  return {
    buffer: input,
    contentType: safeType,
    ext: extFromType(safeType),
    converted: false,
  };
}

const ALLOWED_FALLBACK_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function extFromType(type: string): string {
  if (type === 'image/png') return 'png';
  if (type === 'image/avif') return 'avif';
  if (type === 'image/webp') return 'webp';
  return 'jpg';
}
