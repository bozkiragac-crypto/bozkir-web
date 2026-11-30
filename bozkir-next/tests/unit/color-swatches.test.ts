import { describe, expect, it } from 'vitest';
import { colorSwatch } from '@/lib/color-swatches';

describe('colorSwatch', () => {
  it('bilinen Türkçe renk adını CSS rengine çevirir', () => {
    expect(colorSwatch('Mavi')).toBe('#3b82f6');
    expect(colorSwatch('beyaz')).toBe('#f8fafc');
  });

  it('admin tarafından girilen CSS rengini korur', () => {
    expect(colorSwatch('  #C8A165 ')).toBe('#C8A165');
  });

  it('bilinmeyen dekor adı için kararlı bir CSS rengi üretir', () => {
    const first = colorSwatch('Zenith');
    expect(first).toMatch(/^#[0-9a-f]{6}$/i);
    expect(colorSwatch('Zenith')).toBe(first);
  });
});
