'use client';

import { Dropdown } from '@/components/ui/Dropdown';
import { localizeColor } from '@/data/color-names';
import type { Locale } from '@/i18n/config';
import { colorSwatch } from '@/lib/color-swatches';
import { cn } from '@/lib/utils';

interface ColorFilterProps {
  colors: string[];
  value: string;
  locale: Locale;
  onChange: (value: string) => void;
  allLabel: string;
  ariaLabel: string;
  className?: string;
}

const ALL_DOT = 'var(--surface-2)';

export function ColorFilter({
  colors,
  value,
  locale,
  onChange,
  allLabel,
  ariaLabel,
  className,
}: ColorFilterProps) {
  const options = [
    { value: '', label: `${ariaLabel}: ${allLabel}`, dot: ALL_DOT },
    ...colors.map((color) => ({
      value: color,
      label: `${ariaLabel}: ${localizeColor(color, locale)}`,
      dot: colorSwatch(color),
    })),
  ];

  return (
    <Dropdown
      className={cn('min-w-[11rem]', className)}
      align="start"
      ariaLabel={ariaLabel}
      placement="auto"
      panelClassName="rounded-[6px]"
      showTriggerDot={false}
      value={value}
      onChange={onChange}
      options={options}
    />
  );
}
