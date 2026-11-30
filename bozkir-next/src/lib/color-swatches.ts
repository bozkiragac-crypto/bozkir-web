import { decorKey } from '@/data/color-names';
import { cssColor } from '@/lib/utils';

/**
 * Renk/dokumağaç adlarını filtre noktalarında kullanılabilecek CSS renklerine
 * eşler. Admin bir CSS rengi girdiyse (hex/rgb/…) değer korunur; bilinmeyen
 * marka/seri adları için kararlı, doğal bir ton üretilir.
 */
const KNOWN_SWATCHES: Record<string, string> = {
  mavi: '#3b82f6',
  beyaz: '#f8fafc',
  siyah: '#18181b',
  kırmızı: '#ef4444',
  sarı: '#eab308',
  yeşil: '#22c55e',
  gri: '#9ca3af',
  bej: '#d6c3a5',
  krem: '#f1e7d0',
  antrasit: '#52525b',
  vizon: '#a68a73',
  mürdüm: '#9d174d',
  koton: '#e7ded0',
  altın: '#d4af37',
  gümüş: '#c0c4c9',
  inci: '#e9e4f2',
  sedef: '#efe7dc',
  metalik: '#a1a1aa',
  krom: '#d4d4d8',
  ayna: '#b8c4c9',
  kahve: '#7c4f2d',
  latte: '#b08d6a',
  cappuccino: '#9c7453',
  moka: '#6b442b',
  amber: '#d97706',
  kehribar: '#d97706',
  safir: '#1d4ed8',
  sahra: '#c2a15c',
  kum: '#d9c7a3',
  taş: '#a8a29e',
  toprak: '#8b7355',
  sis: '#b8c0c4',
  kül: '#8b8b8f',
  kar: '#ffffff',
  traverten: '#d8cbb4',
  mermer: '#e7e5e4',
  ceviz: '#7b4b2a',
  meşe: '#c49a6c',
  teak: '#b8793f',
  kayın: '#d2b48c',
  huş: '#e3d5b8',
  çam: '#c2955f',
  'akça ağaç': '#dfc9a3',
  akçağaç: '#dfc9a3',
  zebrano: '#8b5a2b',
  palisender: '#7a3f32',
  vişne: '#8b3a3a',
};

const FALLBACK_PALETTE = ['#c49a6c', '#7b4b2a', '#a68a73', '#9ca3af', '#d6c3a5', '#52525b'];

function paletteIndex(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return Math.abs(hash) % FALLBACK_PALETTE.length;
}

export function colorSwatch(value: string): string {
  const raw = String(value ?? '').trim();
  const explicit = cssColor(raw);
  if (explicit) return explicit;

  const key = decorKey(raw);
  if (KNOWN_SWATCHES[key]) return KNOWN_SWATCHES[key];

  const token = key.split(' ').find((part) => KNOWN_SWATCHES[part]);
  if (token) return KNOWN_SWATCHES[token]!;

  return FALLBACK_PALETTE[paletteIndex(key)]!;
}
