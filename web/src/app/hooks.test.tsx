import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { confirmSelection } from '../features/checkout/checkout-slice';
import { markAppReady, selectAppReady } from './app-slice';
import { useAppDispatch, useAppSelector } from './hooks';
import { createAppStore } from './store';

function wrapperFor(store: ReturnType<typeof createAppStore>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <Provider store={store}>{children}</Provider>;
  };
}

describe('typed store hooks', () => {
  it('dispatch an action and read the updated state through the typed selector', () => {
    const store = createAppStore();
    const { result } = renderHook(
      () => ({
        dispatch: useAppDispatch(),
        ready: useAppSelector(selectAppReady),
      }),
      { wrapper: wrapperFor(store) },
    );

    expect(result.current.ready).toBe(false);
    act(() => {
      result.current.dispatch(markAppReady());
    });
    expect(result.current.ready).toBe(true);
  });

  it('reads the checkout step and moves it to 2 with confirmSelection', () => {
    const store = createAppStore();
    const { result } = renderHook(
      () => ({
        dispatch: useAppDispatch(),
        step: useAppSelector((state) => state.checkout.step),
      }),
      { wrapper: wrapperFor(store) },
    );

    expect(result.current.step).toBe(1);
    act(() => {
      result.current.dispatch(confirmSelection());
    });
    expect(result.current.step).toBe(2);
  });
});
