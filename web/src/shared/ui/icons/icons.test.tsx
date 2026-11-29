import { render } from '@testing-library/react';
import { StoreMark } from '../StoreMark';
import { Check } from './Check';
import { ChevronLeft } from './ChevronLeft';
import { Clock } from './Clock';
import { Cross } from './Cross';

const ICONS = [
  ['ChevronLeft', ChevronLeft],
  ['Check', Check],
  ['Cross', Cross],
  ['Clock', Clock],
  ['StoreMark', StoreMark],
] as const;

describe.each(ICONS)('%s icon', (_name, Icon) => {
  it('is hidden from assistive technology and not focusable by default', () => {
    const { container } = render(<Icon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
  });

  it('forwards className and size props and renders no inline style', () => {
    const { container } = render(<Icon className="icon-test" width={32} height={32} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveClass('icon-test');
    expect(svg).toHaveAttribute('width', '32');
    expect(svg).toHaveAttribute('height', '32');
    expect(svg).not.toHaveAttribute('style');
  });

  it('lets a caller expose the icon when it carries meaning alone', () => {
    const { container } = render(<Icon aria-hidden="false" role="img" aria-label="Icono" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'false');
    expect(svg).toHaveAccessibleName('Icono');
  });
});

describe('StoreMark tone', () => {
  const fills = (container: HTMLElement): (string | null)[] =>
    Array.from(container.querySelectorAll('rect')).map((rect) => rect.getAttribute('fill'));

  it('draws a white card on a currentColor tile by default', () => {
    const { container } = render(<StoreMark />);
    expect(fills(container)).toEqual(['currentColor', '#ffffff', 'currentColor', 'currentColor']);
  });

  it('draws a primary card on a white tile with the inverse tone, so it shows on the primary band', () => {
    const { container } = render(<StoreMark tone="inverse" />);
    expect(fills(container)).toEqual(['#ffffff', '#0f766e', '#ffffff', '#ffffff']);
    expect(container.querySelector('svg')).not.toHaveAttribute('tone');
  });
});
