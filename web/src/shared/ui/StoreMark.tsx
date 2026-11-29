import type { SVGProps } from 'react';

// Hex value of --color-primary. SVG presentation attributes cannot read CSS custom properties.
const PRIMARY = '#0f766e';

export interface StoreMarkProps extends SVGProps<SVGSVGElement> {
  /** 'inverse' draws a white tile with a primary card, for use on the primary-colored band. */
  readonly tone?: 'default' | 'inverse';
}

// Small store mark for the app bar. It is decorative: the store name next to it carries the label.
// The default tone takes the tile color from `currentColor` and draws a white card on it.
export function StoreMark({ tone = 'default', ...props }: StoreMarkProps) {
  const tile = tone === 'inverse' ? '#ffffff' : 'currentColor';
  const card = tone === 'inverse' ? PRIMARY : '#ffffff';
  const stripe = tone === 'inverse' ? '#ffffff' : 'currentColor';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="28"
      height="28"
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <rect width="32" height="32" rx="7" fill={tile} />
      <rect x="6" y="10" width="20" height="13" rx="2.5" fill={card} />
      <rect x="6" y="13" width="20" height="3" fill={stripe} />
      <rect x="9" y="18.5" width="6" height="2" rx="1" fill={stripe} />
    </svg>
  );
}
