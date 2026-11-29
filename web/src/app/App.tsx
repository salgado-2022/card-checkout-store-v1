import { useEffect, useRef } from 'react';
import type { CheckoutStep } from '../features/checkout/checkout-slice';
import { ProductScreen } from '../features/product/components/ProductScreen';
import { useAppSelector } from './hooks';
import styles from './App.module.css';

const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// The step is the only source of navigation. The URL stays at `/` on every step.
function ScreenForStep({ step }: { readonly step: CheckoutStep }) {
  switch (step) {
    case 1:
    case 2:
      return <ProductScreen />;
    case 3:
      return <p className={styles.placeholder}>Resumen del pedido</p>;
    case 4:
      return <p className={styles.placeholder}>Estado del pago</p>;
  }
}

// Moves focus to the first interactive element of the new screen whenever the step changes.
// The first render does not move focus.
export function App() {
  const step = useAppSelector((state) => state.checkout.step);
  const mainRef = useRef<HTMLElement>(null);
  const previousStep = useRef(step);

  useEffect(() => {
    if (previousStep.current === step) {
      return;
    }
    previousStep.current = step;
    const main = mainRef.current;
    if (main === null) {
      return;
    }
    const first = main.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? main).focus();
  }, [step]);

  return (
    <main ref={mainRef} tabIndex={-1} className={styles.page}>
      <ScreenForStep step={step} />
    </main>
  );
}
