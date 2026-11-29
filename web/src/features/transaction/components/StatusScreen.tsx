import { useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '../../../app/hooks';
import { clearCheckout, restartAfterResult } from '../../../app/session-actions';
import { maskedCardLabel } from '../../checkout/validators/card-mask';
import { formatCop } from '../../checkout/validators/money-format';
import { retryPendingCreate, startPolling } from '../transaction-thunks';
import { Countdown } from './Countdown';
import { statusMessage, statusViewKind, TITLES } from './status-view';
import styles from './StatusScreen.module.css';

// Step 4: shows the result of the payment and owns the Poll_Cycle. Every text on screen is fixed
// Spanish copy: `statusReason` is never rendered as it comes from the server.
export function StatusScreen() {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const transaction = useAppSelector((state) => state.transaction);
  const cardSummary = useAppSelector((state) => state.checkout.cardSummary);
  const [cycle, setCycle] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { id } = transaction;

  // The only owner of the AbortController. It depends on the transaction id and the cycle counter
  // only: `pollState` changes while polling, so listing it would restart the loop. The status is read
  // at start time, so a reload at step 4 (the snapshot has no status) resumes polling and a response
  // that already carried a final status starts nothing. A stuck create without an id becomes a
  // polling screen when `retryPendingCreate` stores the id, with no remount.
  useEffect(() => {
    const current = store.getState().transaction;
    if (current.id === null || (current.status !== null && current.status !== 'PENDING')) {
      return undefined;
    }
    const controller = new AbortController();
    void dispatch(startPolling(current.id, controller.signal));
    return () => controller.abort();
  }, [id, cycle, dispatch, store]);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const kind = statusViewKind(transaction);
  const message = statusMessage(kind, transaction.statusReason);
  const isFinal =
    kind === 'approved' || kind === 'declined' || kind === 'voided' || kind === 'error';
  const canRetryPayment = kind === 'declined' || kind === 'voided' || kind === 'error';
  const card = transaction.card ?? cardSummary;
  const backToStore = () => dispatch(clearCheckout());
  const checkAgain = () => {
    if (id === null) {
      void dispatch(retryPendingCreate());
    } else {
      setCycle((value) => value + 1);
    }
  };

  return (
    <section className={styles.screen} data-variant={kind}>
      <div className={styles.live} role="status" aria-live="polite">
        <h1 ref={titleRef} tabIndex={-1} className={`${styles.title} ${styles[kind]}`}>
          {TITLES[kind]}
        </h1>
        <p className={styles.message}>{message}</p>
      </div>
      {kind === 'processing' ? <span className={styles.spinner} aria-hidden="true" /> : null}
      {isFinal ? (
        <dl className={styles.details}>
          {transaction.reference !== null ? (
            <div className={styles.row}>
              <dt>Referencia</dt>
              <dd>{transaction.reference}</dd>
            </div>
          ) : null}
          {transaction.amounts !== null ? (
            <div className={styles.row}>
              <dt>Total</dt>
              <dd>{formatCop(transaction.amounts.totalInCents)}</dd>
            </div>
          ) : null}
          {card !== null ? (
            <div className={styles.row}>
              <dt>Tarjeta</dt>
              <dd>{maskedCardLabel(card.brand, card.lastFour)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {kind === 'approved' ? <Countdown onElapsed={backToStore} /> : null}
      <div className={styles.actions}>
        {kind === 'stuck' ? (
          <button
            type="button"
            className={styles.primary}
            disabled={transaction.pay.status === 'pending'}
            onClick={checkAgain}
          >
            Consultar de nuevo
          </button>
        ) : null}
        {canRetryPayment ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => dispatch(restartAfterResult())}
          >
            Intentar de nuevo
          </button>
        ) : null}
        {kind === 'processing' ? null : (
          <button
            type="button"
            className={kind === 'approved' ? styles.primary : styles.secondary}
            onClick={backToStore}
          >
            Volver a la tienda
          </button>
        )}
      </div>
    </section>
  );
}
