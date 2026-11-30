'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useDictionary } from '@/i18n/DictionaryProvider';
import { Dropdown } from '@/components/ui/Dropdown';
import { track } from '@/lib/analytics';

/** URL ile senkron sıralama seçici (`sirala`); sayfalamayı sıfırlar. */
export function SortSelect() {
  const router = useRouter();
  const params = useSearchParams();
  const routeParams = useParams();
  const { t } = useDictionary();
  const locale = typeof routeParams?.locale === 'string' ? routeParams.locale : 'tr';
  const slug = typeof routeParams?.slug === 'string' ? routeParams.slug : '';
  const basePath = slug ? `/${locale}/kategoriler/${slug}` : `/${locale}/urunler`;
  const active = params.get('sirala') ?? '';

  function onChange(value: string) {
    const sp = new URLSearchParams(params.toString());
    sp.delete('sayfa');
    if (value) sp.set('sirala', value);
    else sp.delete('sirala');
    track('filter_used', { filter: 'sort', value });
    router.push(`${basePath}${sp.toString() ? `?${sp.toString()}` : ''}`, { scroll: false });
  }

  return (
    <Dropdown
      className="min-w-[11rem]"
      align="start"
      ariaLabel={t('catalog.sort')}
      panelClassName="rounded-[6px]"
      value={active}
      onChange={onChange}
      options={[
        { value: '', label: `${t('catalog.sort')}: ${t('catalog.sortNewest')}` },
        { value: 'name-asc', label: `${t('catalog.sort')}: ${t('catalog.sortNameAsc')}` },
        { value: 'name-desc', label: `${t('catalog.sort')}: ${t('catalog.sortNameDesc')}` },
        { value: 'code-asc', label: `${t('catalog.sort')}: ${t('catalog.sortCode')}` },
      ]}
    />
  );
}
