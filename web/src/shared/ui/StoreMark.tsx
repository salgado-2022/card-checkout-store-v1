import type { SVGProps } from 'react';

// Small store mark for the app bar. It is decorative: the store name next to it carries the label.
export function StoreMark(props: SVGProps<SVGSVGElement>) {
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
      <rect width="32" height="32" rx="7" fill="currentColor" />
      <rect x="6" y="10" width="20" height="13" rx="2.5" fill="#ffffff" />
      <rect x="6" y="13" width="20" height="3" fill="currentColor" />
      <rect x="9" y="18.5" width="6" height="2" rx="1" fill="currentColor" />
    </svg>
  );
}
