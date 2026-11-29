import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FocusTrap } from './FocusTrap';

describe('FocusTrap', () => {
  it('passes its attributes to the element it renders', () => {
    render(
      <FocusTrap role="dialog" aria-label="Diálogo de prueba" className="trap">
        <button type="button">Uno</button>
      </FocusTrap>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Diálogo de prueba' });
    expect(dialog).toHaveClass('trap');
  });

  it('keeps Tab from leaving the last control, and returns it to the first', async () => {
    const user = userEvent.setup();
    render(
      <>
        <FocusTrap>
          <button type="button">Primero</button>
          <button type="button">Último</button>
        </FocusTrap>
      </>,
    );

    screen.getByRole('button', { name: 'Último' }).focus();
    await user.tab();

    expect(screen.getByRole('button', { name: 'Primero' })).toHaveFocus();
  });

  it('moves focus to the last control on Shift+Tab from the first one', async () => {
    const user = userEvent.setup();
    render(
      <FocusTrap>
        <button type="button">Primero</button>
        <button type="button">Último</button>
      </FocusTrap>,
    );

    screen.getByRole('button', { name: 'Primero' }).focus();
    await user.tab({ shift: true });

    expect(screen.getByRole('button', { name: 'Último' })).toHaveFocus();
  });

  it('lets Tab move between controls in the middle without intercepting it', async () => {
    const user = userEvent.setup();
    render(
      <FocusTrap>
        <button type="button">Primero</button>
        <button type="button">Medio</button>
        <button type="button">Último</button>
      </FocusTrap>,
    );

    screen.getByRole('button', { name: 'Primero' }).focus();
    await user.tab();

    expect(screen.getByRole('button', { name: 'Medio' })).toHaveFocus();
  });

  it('brings focus back inside when it is outside the trap', () => {
    render(
      <>
        <button type="button">Fuera</button>
        <FocusTrap>
          <button type="button">Primero</button>
          <button type="button">Último</button>
        </FocusTrap>
      </>,
    );

    const trap = screen.getByRole('button', { name: 'Primero' }).parentElement;
    screen.getByRole('button', { name: 'Fuera' }).focus();
    fireEvent.keyDown(trap as HTMLElement, { key: 'Tab' });

    expect(screen.getByRole('button', { name: 'Primero' })).toHaveFocus();
  });

  it('blocks Tab when the trap has no focusable control', () => {
    render(
      <FocusTrap>
        <p>Sin controles</p>
      </FocusTrap>,
    );

    const trap = screen.getByText('Sin controles').parentElement as HTMLElement;
    const notCancelled = fireEvent.keyDown(trap, { key: 'Tab' });

    expect(notCancelled).toBe(false);
  });

  it('ignores keys other than Tab and still calls the caller handler', () => {
    const onKeyDown = jest.fn();
    render(
      <FocusTrap onKeyDown={onKeyDown}>
        <button type="button">Primero</button>
      </FocusTrap>,
    );

    const trap = screen.getByRole('button', { name: 'Primero' }).parentElement as HTMLElement;
    fireEvent.keyDown(trap, { key: 'a' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
