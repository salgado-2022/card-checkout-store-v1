import { useEffect, useRef } from 'react';
import type { CheckoutStep } from '../features/checkout/checkout-slice';
import { CardModal } from '../features/checkout/components/CardModal';
import { SummaryScreen } from '../features/checkout/components/SummaryScreen';
import { ProductScreen } from '../features/product/components/ProductScreen';
import { StatusScreen } from '../features/transaction/components/StatusScreen';
import { payTransaction } from '../features/transaction/transaction-thunks';
import { StoreMark } from '../shared/ui/StoreMark';
import { useAppDispatch, useAppSelector } from './hooks';
import styles from './App.module.css';

const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// The step is the only source of navigation. The URL stays at `/` on every step.
function ScreenForStep({ step }: { readonly step: CheckoutStep }) {
  const dispatch = useAppDispatch();
  switch (step) {
    case 1:
    case 2:
      return <ProductScreen />;
    case 3:
      return <SummaryScreen onPay={() => void dispatch(payTransaction())} />;
    case 4:
      return <StatusScreen />;
  }
}

// Moves focus to the first interactive element of the new screen whenever the step changes.
// The first render does not move focus. Step 2 is the card modal, which moves focus itself, and
// returning from step 2 to step 1 gives focus back to the element that opened the modal. Steps 3
// (SummaryScreen) and 4 (StatusScreen) move focus to their own title, so this effect leaves them alone.
export function App() {
  const step = useAppSelector((state) => state.checkout.step);
  const mainRef = useRef<HTMLElement>(null);
  const previousStep = useRef(step);

  useEffect(() => {
    const previous = previousStep.current;
    previousStep.current = step;
    if (
      previous === step ||
      step === 2 ||
      step === 3 ||
      step === 4 ||
      (previous === 2 && step === 1)
    ) {
      return;
    }
    const main = mainRef.current;
    if (main === null) {
      return;
    }
    const first = main.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? main).focus();
  }, [step]);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <StoreMark className={styles.brandMark} />
          <span className={styles.brandName}>Tienda</span>
        </div>
      </header>
      <main ref={mainRef} tabIndex={-1} className={styles.page}>
        <ScreenForStep step={step} />
        {step === 2 ? <CardModal /> : null}
      </main>
    </div>
  );
}
