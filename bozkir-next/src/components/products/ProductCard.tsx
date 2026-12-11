'use client';

import dynamic from 'next/dynamic';
import { LocaleLink as Link } from '@/components/ui/LocaleLink';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Eye, MoreHorizontal } from 'lucide-react';
import { SmartImage } from '@/components/ui/SmartImage';
import { ImagePlaceholder } from '@/components/ui/ImagePlaceholder';
import { CompareButton, FavoriteButton } from '@/components/products/WishButtons';
import type { Product } from '@/types/product';
import { cn, cssColor } from '@/lib/utils';
import { useDictionary } from '@/i18n/DictionaryProvider';

const ProductQuickView = dynamic(
  () => import('@/components/products/ProductQuickView').then((m) => m.ProductQuickView),
  { ssr: false },
);

let quickViewPreload: Promise<unknown> | null = null;
const preloadedImages = new Set<string>();

function preloadQuickView() {
  if (!quickViewPreload) quickViewPreload = import('@/components/products/ProductQuickView');
  return quickViewPreload;
}

function preloadQuickViewImage(src?: string) {
  if (!src || preloadedImages.has(src)) return;
  preloadedImages.add(src);
  const img = new window.Image();
  img.decoding = 'async';
  img.src = src;
}

function preloadQuickViewAssets(image?: string) {
  void preloadQuickView();
  preloadQuickViewImage(image);
}

export function ProductCard({
  product,
  priority = false,
  imageAspect = 'portrait',
}: {
  product: Product;
  priority?: boolean;
  /** Ana sayfada kare ürün fotoğrafları kare çerçevede boşluksuz görünür. */
  imageAspect?: 'portrait' | 'square';
}) {
  const [broken, setBroken] = useState(false);
  const [brokenAlt, setBrokenAlt] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const { t } = useDictionary();
  const actionsId = `product-actions-${product.id}`;

  useEffect(() => {
    if (!actionsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [actionsOpen]);
  const image = product.thumbnail ?? product.images[0];
  const secondImage = product.images.find((u) => u !== image);
  // Kart alt satırı: kategori + (varsa) kalınlık/yüzey. Renk yalnızca hover
  // rozetlerinde kalır; böylece kartta aynı bilgi iki kez görünmez.
  const thicknessLabel = product.thicknesses?.slice(0, 2).join(' / ');
  // Ürün adı zaten renk/ahşap adıysa aynı metni chip olarak tekrar etme.
  const nameKey = product.name.trim().toLocaleLowerCase('tr');
  const colorChips = (product.colors ?? []).filter(
    (c, i, arr) =>
      c.trim().toLocaleLowerCase('tr') !== nameKey &&
      arr.findIndex(
        (x) => x.trim().toLocaleLowerCase('tr') === c.trim().toLocaleLowerCase('tr'),
      ) === i,
  );
  const meta = [
    product.category,
    product.face ? `${t('product.surface')} ${product.face}` : '',
    thicknessLabel ?? '',
  ]
    .filter(Boolean)
    .join(' · ');
  const ref = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    code: product.code,
    category: product.category,
    face: product.face,
    image,
  };

  return (
    // Kök `div`: aksiyon butonları `<a>` DIŞINDA kardeş olarak durur (geçerli HTML + klavye).
    <div className="group relative" data-product-card>
      <Link
        href={`/urunler/${product.slug}`}
        className="block transition-transform [-webkit-tap-highlight-color:transparent] active:scale-[0.99]"
        onMouseEnter={() => {
          setHover(true);
          preloadQuickViewAssets(product.thumbnail ?? product.images[0]);
        }}
        onMouseLeave={() => setHover(false)}
        onFocus={() => {
          setHover(true);
          preloadQuickViewAssets(product.thumbnail ?? product.images[0]);
        }}
        onBlur={() => setHover(false)}
      >
        <div
          className={cn(
            'sheen relative overflow-hidden rounded-lg bg-surface-2 ring-1 ring-transparent transition-[transform,box-shadow] duration-500 ease-[var(--ease-out-expo)] group-hover:-translate-y-1 group-hover:shadow-[var(--card-shadow)] group-hover:ring-border-strong',
            imageAspect === 'square' ? 'aspect-square' : 'aspect-[4/5]',
          )}
        >
          {image && !broken ? (
            <>
              <SmartImage
                src={image}
                alt={product.name}
                fill
                priority={priority}
                sizes="(max-width: 768px) 50vw, 25vw"
                onError={() => setBroken(true)}
                className={cn(
                  'object-contain transition-transform duration-700 ease-[var(--ease-out-expo)]',
                  imageAspect === 'portrait' && 'p-2',
                )}
              />
              {/* 2. görsel yalnız hover/focus'ta yüklenir (bant genişliği tasarrufu). */}
              {secondImage && hover && !brokenAlt ? (
                <SmartImage
                  src={secondImage}
                  alt=""
                  fill
                  sizes="(max-width: 768px) 50vw, 25vw"
                  onError={() => setBrokenAlt(true)}
                  className={cn(
                    'object-contain opacity-0 transition-opacity duration-700 ease-[var(--ease-out-expo)] group-hover:opacity-100',
                    imageAspect === 'portrait' && 'p-2',
                  )}
                />
              ) : null}
            </>
          ) : (
            <ImagePlaceholder label={t('catalog.imagePreparing')} />
          )}

          {/* Alt scrim — hover'da derinlik */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/40 to-transparent opacity-0 transition-opacity duration-500 ease-[var(--ease-out-expo)] group-hover:opacity-100"
          />
        </div>

        <div className="mt-3 flex items-start justify-between gap-3 sm:mt-4">
          <div className="min-w-0">
            {product.code && (
              <p className="numerals truncate text-xs tracking-[0.16em] text-muted uppercase">
                {product.code}
              </p>
            )}
            <h3 className="link-underline-group mt-1 inline-block text-sm font-medium tracking-tight sm:text-base">
              {product.name}
            </h3>
            <p className="mt-1 text-xs text-muted-strong sm:text-sm">{meta}</p>
            {colorChips.length ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 opacity-100 transition-opacity duration-300 ease-[var(--ease-out-expo)] md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                {colorChips.slice(0, 5).map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[0.75rem] capitalize text-muted-strong"
                  >
                    {cssColor(c) ? (
                      <span
                        className="h-2 w-2 rounded-full border border-border"
                        style={{ backgroundColor: cssColor(c) }}
                        aria-hidden
                      />
                    ) : null}
                    {c}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <ArrowUpRight className="mt-1 h-4 w-4 flex-none text-muted transition-[transform,color] duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
        </div>
      </Link>

      {/* Mobilde yalnızca favori + "diğer işlemler" görünür; karşılaştırma ve
          hızlı bakış ikinci dokunuşa alınır. Masaüstünde hover/focus davranışı korunur. */}
      <div className="absolute end-2 top-2 z-10 flex flex-col items-end gap-2 opacity-100 transition-[opacity,transform] duration-300 ease-[var(--ease-out-expo)] md:translate-x-2 md:opacity-0 md:group-focus-within:translate-x-0 md:group-focus-within:opacity-100 md:group-hover:translate-x-0 md:group-hover:opacity-100">
        <FavoriteButton product={ref} />
        <button
          type="button"
          aria-label={`${product.name} — ${t('catalog.moreActions')}`}
          aria-expanded={actionsOpen}
          aria-controls={actionsId}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setActionsOpen((open) => !open);
          }}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background/85 backdrop-blur transition active:scale-95 hover:border-foreground md:hidden"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </button>
        <div
          id={actionsId}
          className={cn('flex-col gap-2', actionsOpen ? 'flex' : 'hidden', 'md:flex')}
        >
          <CompareButton product={ref} />
          <button
            type="button"
            aria-label={`${product.name} — ${t('catalog.quickView')}`}
            onMouseEnter={() => {
              preloadQuickViewAssets(product.thumbnail ?? product.images[0]);
            }}
            onFocus={() => {
              preloadQuickViewAssets(product.thumbnail ?? product.images[0]);
            }}
            onPointerDown={() => {
              preloadQuickViewAssets(product.thumbnail ?? product.images[0]);
            }}
            onClick={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              await preloadQuickView();
              preloadQuickViewImage(product.thumbnail ?? product.images[0]);
              setQuickOpen(true);
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background/85 backdrop-blur transition active:scale-95 hover:border-foreground"
          >
            <Eye className="h-4 w-4" />
          </button>
        </div>
      </div>

      {quickOpen ? (
        <ProductQuickView product={product} open={quickOpen} onClose={() => setQuickOpen(false)} />
      ) : null}
    </div>
  );
}
