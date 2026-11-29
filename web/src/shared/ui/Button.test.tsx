import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';

describe('Button', () => {
  it('renders a primary button by default with a type of button', () => {
    render(<Button>Pagar</Button>);
    const button = screen.getByRole('button', { name: 'Pagar' });
    expect(button).toHaveClass('button', 'primary');
    expect(button).toHaveAttribute('type', 'button');
  });

  it.each(['primary', 'secondary', 'text'] as const)('applies the %s variant class', (variant) => {
    render(<Button variant={variant}>Acción</Button>);
    expect(screen.getByRole('button', { name: 'Acción' })).toHaveClass(variant);
  });

  it('keeps an explicit type such as submit', () => {
    render(<Button type="submit">Enviar</Button>);
    expect(screen.getByRole('button', { name: 'Enviar' })).toHaveAttribute('type', 'submit');
  });

  it('merges an extra className after the variant classes', () => {
    render(
      <Button variant="secondary" className="extra">
        Volver
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Volver' });
    expect(button).toHaveClass('button', 'secondary', 'extra');
  });

  it('calls onClick when enabled and never when disabled', async () => {
    const onClick = jest.fn();
    const { rerender } = render(<Button onClick={onClick}>Continuar</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        Continuar
      </Button>,
    );
    const disabled = screen.getByRole('button', { name: 'Continuar' });
    expect(disabled).toBeDisabled();
    await userEvent.click(disabled);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('receives keyboard focus', async () => {
    render(<Button>Ver</Button>);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Ver' })).toHaveFocus();
  });
});
