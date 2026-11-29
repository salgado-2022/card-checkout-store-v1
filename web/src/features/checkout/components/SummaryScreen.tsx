import { useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/hooks';
import { formatCop } from '../validators/money-format';
import { maskedCardLabel } from '../validators/card-mask';
import { openEditFromSummary, setStep } from '../checkout-slice';
import { restartAfterProviderError } from '../../../app/session-actions';
import { CardBrandLogo } from './CardBrandLogo';
import { computeSubtotal, computeTotal, isPayEnabled, payErrorView } from './summary';
import styles from './SummaryScreen.module.css';

// The permalinks come from the API. Only an https URL becomes a link, so a javascript: or http: value
// from an unexpected response can never be rendered as a clickable href.
function httpsOnly(url: string): string | undefined {
  try {
    return new URL(url).protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

const TITLE_ID = 'summary-title';

export interface SummaryScreenProps {
  // Extension point for the pay action. Task 2.19 passes the payTransaction() thunk dispatcher here.
  // The screen never builds the request itself: it only reports the click.
  readonly onPay: () => void;
}

// Step 3: order summary and pay button. It shows amounts computed by the API flow (the total here is
// for display only) and reads the pay state from the transaction slice. It holds only the two
// checkbox values in local state; nothing here touches Card_Data.
export function SummaryScreen({ onPay }: SummaryScreenProps) {
  const dispatch = useAppDispatch();
  const product = useAppSelector((state) =>
    state.product.items.find((item) => item.id === state.product.selectedProductId),
  );
  const quantity = useAppSelector((state) => state.product.quantity);
  const checkout = useAppSelector((state) => state.checkout);
  const pay = useAppSelector((state) => state.transaction.pay);
  const [termsChecked, setTermsChecked] = useState(false);
  const [personalAuthChecked, setPersonalAuthChecked] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The summary is a new layer, so focus moves to its title. App skips its own focus move for step 3.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const { fees, acceptanceTokens, cardSummary, delivery, installments } = checkout;
  // The step only becomes 3 through submitSucceeded, which fills all of these. The guard keeps the
  // types honest and renders nothing if a restart cleared them first.
  if (product === undefined || fees === null || acceptanceTokens === null || cardSummary === null) {
    return null;
  }

  const subtotal = computeSubtotal(product.priceInCents, quantity);
  const total = computeTotal(
    product.priceInCents,
    quantity,
    fees.baseFeeInCents,
    fees.deliveryFeeInCents,
  );
  const isPending = pay.status === 'pending';
  const errorView = payErrorView(pay.failure);
  const canPay = isPayEnabled(termsChecked, personalAuthChecked) && !isPending;
  const payLabel = `Pagar ${formatCop(total)}`;

  return (
    <div className={styles.backdrop}>
      <section className={styles.sheet} aria-labelledby={TITLE_ID}>
        <h1 id={TITLE_ID} ref={titleRef} tabIndex={-1} className={styles.title}>
          Resumen del pedido
        </h1>

        <div className={styles.block}>
          <p className={styles.productLine}>
            {product.name} × {quantity}
          </p>
          <dl className={styles.amounts}>
            <div className={styles.amountRow}>
              <dt>Subtotal</dt>
              <dd>{formatCop(subtotal)}</dd>
            </div>
            <div className={styles.amountRow}>
              <dt>Tarifa base</dt>
              <dd>{formatCop(fees.baseFeeInCents)}</dd>
            </div>
            <div className={styles.amountRow}>
              <dt>Tarifa de entrega</dt>
              <dd>{formatCop(fees.deliveryFeeInCents)}</dd>
            </div>
            <div className={`${styles.amountRow} ${styles.totalRow}`}>
              <dt>Total</dt>
              <dd>{formatCop(total)}</dd>
            </div>
          </dl>
        </div>

        <div className={styles.block}>
          <div className={styles.cardRow}>
            <div className={styles.logoBox}>
              <CardBrandLogo brand={cardSummary.brand} />
            </div>
            <p className={styles.cardText}>
              {maskedCardLabel(cardSummary.brand, cardSummary.lastFour)}
            </p>
          </div>
          <p className={styles.text}>
            {installments} {installments === 1 ? 'cuota' : 'cuotas'}
          </p>
        </div>

        <div className={styles.block}>
          <h2 className={styles.subtitle}>Entrega</h2>
          <p className={styles.text}>{delivery.recipientName}</p>
          <p className={styles.text}>{delivery.addressLine1}</p>
          {delivery.addressLine2 ? <p className={styles.text}>{delivery.addressLine2}</p> : null}
          <p className={styles.text}>
            {delivery.city}, {delivery.department}
          </p>
          {delivery.postalCode ? <p className={styles.text}>{delivery.postalCode}</p> : null}
          <button
            type="button"
            className={styles.linkButton}
            disabled={isPending}
            onClick={() => dispatch(openEditFromSummary())}
          >
            Editar
          </button>
        </div>

        <fieldset className={styles.terms}>
          <legend className={styles.subtitle}>Autorizaciones</legend>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={termsChecked}
              onChange={(event) => setTermsChecked(event.target.checked)}
            />
            <span>
              Acepto los{' '}
              <a
                href={httpsOnly(acceptanceTokens.acceptanceToken.permalink)}
                target="_blank"
                rel="noopener noreferrer"
              >
                términos y condiciones
              </a>
            </span>
          </label>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={personalAuthChecked}
              onChange={(event) => setPersonalAuthChecked(event.target.checked)}
            />
            <span>
              Autorizo el tratamiento de mis{' '}
              <a
                href={httpsOnly(acceptanceTokens.acceptPersonalAuth.permalink)}
                target="_blank"
                rel="noopener noreferrer"
              >
                datos personales
              </a>
            </span>
          </label>
        </fieldset>

        {errorView.kind !== 'none' ? (
          <div role="alert" className={styles.alert}>
            <p className={styles.text}>{errorView.message}</p>
            {errorView.kind === 'insufficient-stock' && errorView.available !== null ? (
              <p className={styles.text}>Unidades disponibles: {errorView.available}</p>
            ) : null}
          </div>
        ) : null}

        {errorView.kind === 'insufficient-stock' ? (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => dispatch(setStep(1))}
          >
            Volver al catálogo
          </button>
        ) : null}

        {errorView.kind === 'provider-error' ? (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => dispatch(restartAfterProviderError())}
          >
            Intentar de nuevo
          </button>
        ) : null}

        {errorView.kind === 'insufficient-stock' || errorView.kind === 'provider-error' ? null : (
          <button
            type="button"
            className={styles.primaryButton}
            disabled={!canPay}
            aria-busy={isPending}
            onClick={onPay}
          >
            {isPending ? <span className={styles.spinner} aria-hidden="true" /> : null}
            {payLabel}
          </button>
        )}
      </section>
    </div>
  );
}
