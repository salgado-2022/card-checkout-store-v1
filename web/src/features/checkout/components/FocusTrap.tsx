import { useRef, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';

const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export interface FocusTrapProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
}

// Keeps Tab and Shift+Tab inside the element. Focus that is outside the element, or on the last
// (or first, for Shift+Tab) focusable item, wraps around to the other end.
export function FocusTrap({ children, onKeyDown, ...rest }: FocusTrapProps) {
  const ref = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    onKeyDown?.(event);
    const container = ref.current;
    if (event.key !== 'Tab' || container === null) {
      return;
    }
    const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items.at(0);
    const last = items.at(-1);
    if (first === undefined || last === undefined) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    const outside = active === null || !container.contains(active);
    if (event.shiftKey && (outside || active === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (outside || active === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div {...rest} ref={ref} onKeyDown={handleKeyDown}>
      {children}
    </div>
  );
}
