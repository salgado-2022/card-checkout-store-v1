import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/hooks';
import { describeApiError } from '../../../shared/api/error-messages';
import type { CustomerDraft, DeliveryDraft } from '../../../shared/api/types';
import { Button } from '../../../shared/ui/Button';
import { Cross } from '../../../shared/ui/icons/Cross';
import {
  closeCardModal,
  updateCustomerField,
  updateDeliveryField,
  type CustomerFieldUpdate,
  type DeliveryFieldUpdate,
  type SubmitError,
} from '../checkout-slice';
import { submitCardModal } from '../checkout-thunks';
import { detectBrand } from '../validators/card-brand';
import { cardDigits } from '../validators/card-mask';
import type { YearMonth } from '../validators/expiry';
import {
  FIELD_ORDER,
  fieldInputId,
  firstInvalidField,
  formatCardInput,
  splitExpiry,
  validateForm,
  type CardValues,
  type FieldName,
} from '../validators/form-errors';
import { CardSection } from './CardSection';
import { DeliverySection } from './DeliverySection';
import { FocusTrap } from './FocusTrap';
import styles from './CardModal.module.css';

const EMPTY_CARD: CardValues = { number: '', holder: '', expiry: '', cvc: '' };
const TITLE_ID = 'card-modal-title';

// Messages for a failed submit. The provider text is never shown: 422 has a fixed message.
function describeSubmitError(error: SubmitError): string {
  if (error === 'provider-rejected') {
    return 'Revisa los datos de tu tarjeta.';
  }
  if (error === 'provider-error') {
    return 'No pudimos validar tu tarjeta. Intenta de nuevo.';
  }
  return describeApiError(error);
}

// Stops the page behind the modal from scrolling. overflow: hidden alone does not stop touch
// scrolling on iOS Safari before 16, so the body is also fixed at the current offset. On unlock the
// previous inline styles come back and the page scrolls to the saved offset again.
function lockBodyScroll(): () => void {
  const { style } = document.body;
  const saved = {
    overflow: style.overflow,
    position: style.position,
    top: style.top,
    width: style.width,
  };
  const offset = window.scrollY;
  style.overflow = 'hidden';
  style.position = 'fixed';
  style.top = `-${offset}px`;
  style.width = '100%';
  return () => {
    style.overflow = saved.overflow;
    style.position = saved.position;
    style.top = saved.top;
    style.width = saved.width;
    if (offset > 0) {
      window.scrollTo(0, offset);
    }
  };
}

function currentMonth(): YearMonth {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

// The element focused when the modal opens. Null when focus is on the body, for example after the
// summary's "Editar" control unmounted.
function activeHtmlElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

// Card modal of step 2. Card data lives only in this component's state. It is handed to
// submitCardModal on submit and is never written to Redux, storage or logs. Customer and delivery
// data are stored in Redux as the user types.
export function CardModal() {
  const dispatch = useAppDispatch();
  const customer = useAppSelector((state) => state.checkout.customer);
  const delivery = useAppSelector((state) => state.checkout.delivery);
  const submit = useAppSelector((state) => state.checkout.submit);

  const [card, setCard] = useState<CardValues>(EMPTY_CARD);
  const [installments, setInstallments] = useState(1);
  const [touched, setTouched] = useState<ReadonlySet<FieldName>>(() => new Set());
  // The element that had focus when the modal opened, usually the "Comprar" button.
  const [opener] = useState(activeHtmlElement);
  const numberRef = useRef<HTMLInputElement>(null);

  const isPending = submit.status === 'pending';
  const errors = validateForm({ card, customer, delivery }, currentMonth());
  const errorFor = (name: FieldName): string | undefined =>
    touched.has(name) ? errors[name] : undefined;
  const brand = detectBrand(cardDigits(card.number));

  useEffect(() => {
    numberRef.current?.focus();
    // Requirement 5.8: focus returns to the opener. Without a connected opener, focus goes to the
    // page main element so keyboard users do not lose their place.
    return () => {
      if (opener?.isConnected) {
        opener.focus();
      } else {
        document.querySelector<HTMLElement>('main')?.focus();
      }
    };
  }, [opener]);

  useEffect(() => lockBodyScroll(), []);

  // A field shows its error after it loses focus only when the shopper typed something in it.
  // Leaving an empty field shows nothing: "required" errors appear on submit, so tabbing through
  // the form never paints every field red.
  function touch(name: FieldName): void {
    if (fieldValue(name).trim() === '') {
      return;
    }
    setTouched((previous) => new Set(previous).add(name));
  }

  function fieldValue(name: FieldName): string {
    if (name === 'number' || name === 'holder' || name === 'expiry' || name === 'cvc') {
      return card[name];
    }
    const key = name.slice(name.indexOf('.') + 1);
    const value = name.startsWith('customer.')
      ? customer[key as keyof CustomerDraft]
      : delivery[key as keyof DeliveryDraft];
    return value ?? '';
  }

  function changeCard(field: keyof CardValues, raw: string): void {
    setCard((previous) => ({ ...previous, [field]: formatCardInput(field, raw) }));
  }

  function changeCustomer(field: keyof CustomerDraft, value: string): void {
    dispatch(updateCustomerField({ field, value } as CustomerFieldUpdate));
  }

  function changeDelivery(field: keyof DeliveryDraft, value: string): void {
    dispatch(updateDeliveryField({ field, value } as DeliveryFieldUpdate));
  }

  function close(): void {
    dispatch(closeCardModal());
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      close();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isPending) {
      return;
    }
    const first = firstInvalidField(errors);
    if (first !== undefined) {
      setTouched(new Set(FIELD_ORDER));
      document.getElementById(fieldInputId(first))?.focus();
      return;
    }
    const { expMonth, expYear } = splitExpiry(card.expiry);
    await dispatch(
      submitCardModal(
        { number: cardDigits(card.number), cvc: card.cvc, expMonth, expYear, holder: card.holder },
        { customer, installments },
      ),
    );
    // Whatever the answer, the CVC is never kept. Number and expiry stay for a correction.
    setCard((previous) => ({ ...previous, cvc: '' }));
  }

  return (
    <div className={styles.overlay}>
      <FocusTrap
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        onKeyDown={handleKeyDown}
      >
        <header className={styles.header}>
          <h2 id={TITLE_ID} className={styles.title}>
            Datos de pago y entrega
          </h2>
          <button type="button" className={styles.close} aria-label="Cerrar" onClick={close}>
            <Cross />
          </button>
        </header>

        <form className={styles.form} noValidate onSubmit={handleSubmit} aria-busy={isPending}>
          <div className={styles.body}>
            <CardSection
              card={card}
              brand={brand}
              installments={installments}
              errorFor={errorFor}
              numberRef={numberRef}
              onCardChange={changeCard}
              onBlur={touch}
              onInstallmentsChange={setInstallments}
            />

            <DeliverySection
              customer={customer}
              delivery={delivery}
              errorFor={errorFor}
              onCustomerChange={changeCustomer}
              onDeliveryChange={changeDelivery}
              onBlur={touch}
            />
          </div>

          <div className={styles.footer}>
            {submit.status === 'error' && submit.error !== null ? (
              <p role="alert" className={styles.submitError}>
                {describeSubmitError(submit.error)}
              </p>
            ) : null}

            <Button type="submit" variant="primary" className={styles.submit} disabled={isPending}>
              {isPending ? (
                <>
                  <span className={styles.spinner} aria-hidden="true" />
                  Validando tu tarjeta…
                </>
              ) : (
                'Continuar'
              )}
            </Button>
          </div>
        </form>
      </FocusTrap>
    </div>
  );
}
