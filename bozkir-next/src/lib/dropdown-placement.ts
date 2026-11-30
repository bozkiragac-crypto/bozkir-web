/** Açılır listelerin viewport içindeki konumunu hesaplar. */

export type DropdownPlacement = 'auto' | 'bottom' | 'top';

export interface DropdownAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

export interface DropdownViewport {
  width: number;
  height: number;
}

export interface DropdownPositionOptions {
  align?: 'start' | 'end';
  gap?: number;
  minWidth?: number;
  edgePadding?: number;
  /** `auto`: varsayılan aşağı, yeterli alan yoksa üst alan daha büyükse yukarı. */
  placement?: DropdownPlacement;
}

export interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
}

/** Tetikleyiciye göre panel koordinatlarını döndürür (portal/fixed kullanımı için). */
export function positionDropdown(
  anchor: DropdownAnchorRect,
  panelHeight: number,
  viewport: DropdownViewport,
  options: DropdownPositionOptions = {},
): DropdownPosition {
  const { align = 'end', gap = 8, minWidth = 192, edgePadding = 8, placement = 'auto' } = options;

  const width = Math.max(anchor.width, minWidth);
  let left = align === 'start' ? anchor.left : anchor.right - width;
  left = Math.max(edgePadding, Math.min(left, viewport.width - width - edgePadding));

  const spaceBelow = viewport.height - anchor.bottom - gap;
  const spaceAbove = anchor.top - gap;
  const openUp =
    placement === 'top' ||
    (placement === 'auto' && panelHeight > spaceBelow && spaceAbove > spaceBelow);
  const top = openUp ? Math.max(edgePadding, anchor.top - panelHeight - gap) : anchor.bottom + gap;

  return { top, left, width, openUp };
}
