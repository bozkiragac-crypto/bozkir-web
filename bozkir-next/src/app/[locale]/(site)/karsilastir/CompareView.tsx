'use client';

import { LocaleLink as Link } from '@/components/ui/LocaleLink';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { Scale, Trash2, X, ArrowRight } from 'lucide-react';
import { useFavorites } from '@/components/providers/FavoritesProvider';
import { useDictionary } from '@/i18n/DictionaryProvider';
import { PageHero } from '@/components/ui/PageHero';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Container } from '@/components/ui/Container';
import { ShareListButton, useImportFromUrl } from '@/components/products/ListImport';
import { PrintButton } from '@/components/products/PrintButton';
import { fetchProductBatch } from '@/lib/api/product-batch';
import { ImagePlaceholder } from '@/components/ui/ImagePlaceholder';
import { isMeaningfulCode, isMeaningfulSurface } from '@/lib/product-display';
import { cn } from '@/lib/utils';
import type { Product } from '@/types/product';

export function CompareView({ logo }: { logo?: string }) {
  const { compare, ready, removeCompare, clearCompare, favorites, toggleCompare } = useFavorites();
  const { t, locale } = useDictionary();
  const [details, setDetails] = useState<Record<string, Product>>({});
  const [onlyDiff, setOnlyDiff] = useState(false);
  const { imported } = useImportFromUrl('compare');

  useEffect(() => {
    let cancelled = false;
    const missing = compare.filter((c) => !details[c.slug]);
    if (missing.length === 0) return;
    fetchProductBatch(
      missing.map((c) => c.slug),
      locale,
    ).then((results) => {
      if (cancelled || results.length === 0) return;
      setDetails((prev) => {
        const next = { ...prev };
        for (const p of results) next[p.slug] = p;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare]);

  const items = compare.map((c) => ({ ref: c, product: details[c.slug] }));
  const quoteHref = `/teklif-al?urunler=${compare.map((c) => encodeURIComponent(c.slug)).join(',')}`;

  // Fark vurgusu için satır değerleri (aynı olanlar soluk, farklılar öne çıkar).
  // Favorilerden gelen `ref` eski/kirli veri taşıyabilir; kod ve yüzey değerleri
  // gösterim kurallarından geçirilir (anlamsız değerler "—" olur).
  const codeOf = (entry: (typeof items)[number]) => {
    const { ref, product } = entry;
    const code = product?.code ?? ref.code;
    if (!code) return '—';
    return isMeaningfulCode(code, product?.category ?? ref.category, product?.name ?? ref.name)
      ? code
      : '—';
  };
  const surfaceOf = (entry: (typeof items)[number]) => {
    const { ref, product } = entry;
    const surface = product?.face ?? ref.face;
    return isMeaningfulSurface(surface) ? String(surface) : '—';
  };
  const baseRows: { label: string; values: string[]; numerals?: boolean }[] = [
    {
      label: t('compare.code'),
      values: items.map(codeOf),
      numerals: true,
    },
    {
      label: t('compare.category'),
      values: items.map(({ ref, product }) => product?.category ?? ref.category ?? '—'),
    },
    {
      label: t('compare.surface'),
      values: items.map(surfaceOf),
    },
    {
      label: t('product.dimensions'),
      values: items.map(({ product }) => product?.dimensions?.trim() || '—'),
      numerals: true,
    },
    {
      label: t('compare.thickness'),
      values: items.map(({ product }) =>
        product?.thicknesses?.length ? product.thicknesses.join(' · ') : '—',
      ),
      numerals: true,
    },
    {
      label: t('product.availability'),
      values: items.map(({ product }) => {
        switch (product?.availabilityStatus) {
          case 'in_stock':
            return t('product.availabilityInStock');
          case 'on_order':
            return t('product.availabilityOnOrder');
          case 'check_availability':
            return t('product.availabilityCheck');
          default:
            return '\u2014';
        }
      }),
    },
  ];

  // Admin'den girilen teknik özellikler: tüm ürünlerdeki etiketlerin birleşimi.
  // Aynı etiket (TR büyük/küçük harf duyarsız) tek satırda gösterilir.
  const seenLabels = new Set(baseRows.map((r) => r.label.trim().toLocaleLowerCase('tr')));
  const specLabels: string[] = [];
  for (const { product } of items) {
    for (const spec of product?.technicalSpecs ?? []) {
      const key = spec.label.trim().toLocaleLowerCase('tr');
      if (!key || seenLabels.has(key)) continue;
      seenLabels.add(key);
      specLabels.push(spec.label.trim());
    }
  }
  const specRows = specLabels.map((label) => ({
    label,
    values: items.map(({ product }) => {
      const key = label.toLocaleLowerCase('tr');
      const match = product?.technicalSpecs?.find(
        (spec) => spec.label.trim().toLocaleLowerCase('tr') === key,
      );
      return match?.value ?? '—';
    }),
  }));

  // Tamamen boş satırları (tüm ürünlerde "—") tabloya hiç koyma.
  const rows: { label: string; values: string[]; numerals?: boolean }[] = [
    ...baseRows,
    ...specRows,
  ].filter((row) => row.values.some((value) => value && value !== '—'));
  const differing = new Set(rows.filter((r) => new Set(r.values).size > 1).map((r) => r.label));
  const visibleRows = onlyDiff ? rows.filter((r) => differing.has(r.label)) : rows;

  return (
    <div data-print-page>
      <div data-print-area>
        <PageHero
          eyebrow={t('compare.title')}
          eyebrowClassName="print:hidden"
          title={t('compare.title')}
          description={t('compare.description')}
          crumbs={[{ label: t('common.home'), href: '/' }, { label: t('compare.title') }]}
          leading={
            <div className="hidden print:block">
              <BrandLogo className="mb-4 h-12" priority alt={t('meta.brand')} src={logo} />
            </div>
          }
          className="print:pt-0 print:pb-4"
        />
        <Container className="pb-28 print:pb-0">
          {imported > 0 && (
            <p className="no-print mb-6 rounded-lg border border-border bg-surface px-5 py-3 text-sm text-muted-strong">
              {t('favorites.imported')}
            </p>
          )}
          {!ready ? (
            <p className="py-20 text-center text-sm text-muted">{t('common.loading')}</p>
          ) : items.length === 0 ? (
            <div className="py-20 text-center">
              <Scale className="mx-auto h-10 w-10 text-muted" />
              <p className="mt-5 text-lg">{t('compare.empty')}</p>
              <p className="mt-2 text-sm text-muted-strong">{t('compare.emptyHint')}</p>
              <Link
                href="/urunler"
                className="mt-8 inline-flex h-12 items-center rounded-full bg-foreground px-7 text-sm font-medium text-background"
              >
                {t('nav.products')}
              </Link>
            </div>
          ) : (
            <>
              <div className="no-print mt-10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="numerals text-sm text-muted-strong">
                    {items.length}/4 {t('compare.counter')}{' '}
                    {items.length < 2 && t('compare.minTwo')}
                  </p>
                  {items.length > 1 && differing.size > 0 && (
                    <button
                      type="button"
                      aria-pressed={onlyDiff}
                      onClick={() => setOnlyDiff((value) => !value)}
                      className={cn(
                        'inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm transition',
                        onlyDiff
                          ? 'border-transparent bg-foreground text-background'
                          : 'border-border text-muted-strong hover:border-foreground hover:text-foreground',
                      )}
                    >
                      {onlyDiff ? t('compare.showAll') : t('compare.onlyDiff')}
                      <span className="numerals text-xs opacity-80">
                        {t('compare.diffCount').replace('{count}', String(differing.size))}
                      </span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-3">
                  <PrintButton />
                  <ShareListButton slugs={compare.map((c) => c.slug)} />
                  <button
                    type="button"
                    onClick={clearCompare}
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-border px-4 text-sm text-muted-strong transition hover:border-foreground hover:text-foreground"
                  >
                    <Trash2 className="h-4 w-4" /> {t('favorites.clear')}
                  </button>
                  <Link
                    href={quoteHref}
                    aria-disabled={items.length < 2 || undefined}
                    tabIndex={items.length < 2 ? -1 : undefined}
                    className={`inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-medium ${
                      items.length >= 2
                        ? 'bg-foreground text-background'
                        : 'pointer-events-none bg-surface-2 text-muted'
                    }`}
                  >
                    {t('compare.quoteAll')} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
                  </Link>
                </div>
              </div>

              {/* Mobil: kart yığını */}
              <div className="no-print mt-8 grid gap-5 md:hidden">
                {items.map(({ ref, product }, productIndex) => {
                  const src = product?.thumbnail ?? product?.images?.[0] ?? ref.image;
                  return (
                    <div key={ref.slug} className="rounded-xl border border-border bg-surface p-5">
                      <div className="flex items-start gap-4">
                        <Link
                          href={`/urunler/${ref.slug}`}
                          className="relative block h-24 w-24 flex-none overflow-hidden rounded-lg bg-surface-2"
                        >
                          {src ? (
                            <Image
                              src={src}
                              alt={product?.name ?? ref.name}
                              fill
                              sizes="96px"
                              className="object-contain p-1"
                            />
                          ) : (
                            <ImagePlaceholder iconClassName="h-5 w-5" />
                          )}
                        </Link>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/urunler/${ref.slug}`}
                            className="text-base font-medium leading-snug"
                          >
                            {product?.name ?? ref.name}
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeCompare(ref.slug)}
                            aria-label={t('quote.removeProduct')}
                            className="mt-3 inline-flex h-11 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-strong transition hover:border-foreground hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" /> {t('quote.removeProduct')}
                          </button>
                        </div>
                      </div>
                      <dl className="mt-4 divide-y divide-border border-t border-border">
                        {visibleRows.map((row) => {
                          const value = row.values[productIndex] ?? '—';
                          const hi = differing.has(row.label);
                          return (
                            <div
                              key={row.label}
                              className="flex items-center justify-between gap-4 py-2.5 text-sm"
                            >
                              <dt className="text-xs tracking-[0.14em] text-muted uppercase">
                                {row.label}
                              </dt>
                              <dd
                                className={cn(
                                  'min-w-0 break-words text-end',
                                  row.numerals && 'numerals',
                                  hi ? 'font-medium' : 'text-muted-strong',
                                )}
                              >
                                {value}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                      <div className="mt-4 flex gap-2">
                        <Link
                          href={`/urunler/${ref.slug}`}
                          className="inline-flex h-11 flex-1 items-center justify-center rounded-full border border-border text-xs transition hover:border-foreground"
                        >
                          {t('common.viewProduct')}
                        </Link>
                        <Link
                          href={`/teklif-al?urun=${encodeURIComponent(ref.slug)}`}
                          className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-foreground text-xs text-background"
                        >
                          {t('common.getQuote')}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Karşılaştırma tablosu (masaüstü) */}
              <div className="mt-8 hidden overflow-x-auto pb-4 md:block print:block">
                <table className="w-full min-w-[640px] border-collapse text-start text-sm">
                  <caption className="sr-only">{t('compare.title')}</caption>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        className="sticky start-0 z-10 w-28 bg-background pb-4 align-bottom"
                      />
                      {items.map(({ ref, product }) => (
                        <th
                          key={ref.slug}
                          scope="col"
                          className="bg-background pb-4 pe-4 align-bottom"
                        >
                          <button
                            type="button"
                            onClick={() => removeCompare(ref.slug)}
                            aria-label={t('quote.removeProduct')}
                            className="no-print float-end flex h-11 w-11 items-center justify-center rounded-full border border-border text-muted-strong transition hover:border-foreground hover:text-foreground"
                          >
                            <X className="h-4 w-4" />
                          </button>
                          <Link href={`/urunler/${ref.slug}`} className="group block">
                            <div className="relative aspect-square w-40 overflow-hidden rounded-md bg-surface-2">
                              {(product?.thumbnail ?? product?.images?.[0] ?? ref.image) ? (
                                <Image
                                  src={
                                    (product?.thumbnail ??
                                      product?.images?.[0] ??
                                      ref.image) as string
                                  }
                                  alt={product?.name ?? ref.name}
                                  fill
                                  sizes="160px"
                                  className="object-contain p-2 transition-transform duration-700"
                                />
                              ) : (
                                <ImagePlaceholder iconClassName="h-5 w-5" />
                              )}
                            </div>
                            <p className="mt-3 max-w-[10rem] text-sm font-medium leading-snug">
                              {product?.name ?? ref.name}
                            </p>
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRows.map((row) => {
                      const highlight = new Set(row.values).size > 1;
                      return (
                        <tr key={row.label}>
                          <th className="sticky start-0 z-10 bg-background py-4 pe-4 text-xs font-normal tracking-[0.14em] text-muted uppercase">
                            {row.label}
                          </th>
                          {row.values.map((value, i) => (
                            <td
                              key={items[i]?.ref.slug ?? i}
                              className={cn('py-4 pe-4', row.numerals && 'numerals')}
                            >
                              <span
                                className={cn(
                                  highlight
                                    ? 'rounded-md bg-surface-2 px-2 py-1 font-medium'
                                    : 'text-muted-strong',
                                )}
                              >
                                {value}
                              </span>
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                    <tr>
                      <th className="sticky start-0 z-10 bg-background py-4 pe-4 text-xs font-normal tracking-[0.14em] text-muted uppercase">
                        {t('compare.actions')}
                      </th>
                      {items.map(({ ref }) => (
                        <td key={ref.slug} className="py-4 pe-4">
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href={`/urunler/${ref.slug}`}
                              className="inline-flex h-11 items-center rounded-full border border-border px-4 text-xs transition hover:border-foreground"
                            >
                              {t('common.viewProduct')}
                            </Link>
                            <Link
                              href={`/teklif-al?urun=${encodeURIComponent(ref.slug)}`}
                              className="inline-flex h-11 items-center rounded-full bg-foreground px-4 text-xs text-background"
                            >
                              {t('common.getQuote')}
                            </Link>
                          </div>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Favorilerden hızlı ekleme */}
              {favorites.length > 0 && (
                <div className="no-print mt-10">
                  <h2 className="text-lg font-medium tracking-tight">
                    {t('compare.addFromFavorites')}
                  </h2>
                  <ul className="mt-4 flex flex-wrap gap-3">
                    {favorites.map((f) => {
                      const inList = compare.some((c) => c.slug === f.slug);
                      return (
                        <li key={f.slug}>
                          <button
                            type="button"
                            onClick={() => toggleCompare(f)}
                            disabled={inList}
                            className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm transition ${
                              inList
                                ? 'border-transparent bg-foreground text-background'
                                : 'border-border hover:border-foreground'
                            }`}
                          >
                            {f.name}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </Container>
      </div>
    </div>
  );
}
