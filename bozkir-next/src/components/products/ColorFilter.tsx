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
  /** `sheet`: mobil alt-sayfada native select yerine dokunmalı swatch ızgarası. */
  variant?: 'pill' | 'sheet';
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
  variant = 'pill',
}: ColorFilterProps) {
  const options = [
    { value: '', label: allLabel, dot: ALL_DOT },
    ...colors.map((color) => ({
      value: color,
      label: localizeColor(color, locale),
      dot: colorSwatch(color),
    })),
  ];
  const preview = (value ? [value] : colors.slice(0, 3)).map(colorSwatch);

  if (variant === 'sheet') {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={ariaLabel}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value || '__all'}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={selected}
              title={option.label}
              className={cn(
                'tap-target inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-start text-xs transition-colors',
                selected
                  ? 'border-foreground bg-surface-2 text-foreground'
                  : 'border-border text-muted-strong hover:border-foreground hover:text-foreground',
              )}
            >
              <span
                className="h-3.5 w-3.5 flex-none rounded-full border border-black/10 ring-1 ring-surface"
                style={{ backgroundColor: option.dot }}
                aria-hidden
              />
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <Dropdown
      className={cn('min-w-[13rem]', className)}
      align="start"
      ariaLabel={ariaLabel}
      placement="auto"
      panelClassName="rounded-[6px]"
      value={value}
      onChange={onChange}
      options={options}
      previewDots={preview}
    />
  );
}
