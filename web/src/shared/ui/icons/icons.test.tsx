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
