import { describe, expect, it } from 'vitest';
import { positionDropdown } from '@/lib/dropdown-placement';

const anchor = { top: 120, bottom: 164, left: 600, right: 780, width: 180 };
const viewport = { width: 1024, height: 800 };

describe('positionDropdown', () => {
  it('yeterli alan varsa paneli tetikleyicinin altına yerleştirir', () => {
    expect(positionDropdown(anchor, 240, viewport)).toEqual({
      top: 172,
      left: 588,
      width: 192,
      openUp: false,
    });
  });

  it('alt alan yetersiz ve üst alan daha büyükse paneli yukarı çevirir', () => {
    const bottomAnchor = { ...anchor, top: 700, bottom: 744 };
    expect(positionDropdown(bottomAnchor, 240, viewport)).toEqual({
      top: 452,
      left: 588,
      width: 192,
      openUp: true,
    });
  });

  it('placement bottom ise alt alan yetersiz olsa bile flip yapmaz', () => {
    const bottomAnchor = { ...anchor, top: 700, bottom: 744 };
    expect(positionDropdown(bottomAnchor, 240, viewport, { placement: 'bottom' })).toEqual({
      top: 752,
      left: 588,
      width: 192,
      openUp: false,
    });
  });

  it('panel ekran dışına taşmasın diye yatay konumu sınırlar', () => {
    const leftAnchor = { ...anchor, left: 4, right: 100, width: 96 };
    expect(positionDropdown(leftAnchor, 240, viewport, { align: 'start' }).left).toBe(8);
  });
});
