import type { RefObject } from 'react';
import type { CardBrand } from '../../../shared/api/types';
import type { CardValues, FieldName } from '../validators/form-errors';
import { CardBrandLogo } from './CardBrandLogo';
import { FormField, fieldA11y } from './FormField';
import formStyles from './FormFields.module.css';
import styles from './CardSection.module.css';

export const MAX_INSTALLMENTS = 36;
const INSTALLMENT_OPTIONS = Array.from({ length: MAX_INSTALLMENTS }, (_, index) => index + 1);

export interface CardSectionProps {
  readonly card: CardValues;
  readonly brand: CardBrand | null;
  readonly installments: number;
  readonly errorFor: (name: FieldName) => string | undefined;
  readonly numberRef: RefObject<HTMLInputElement>;
  readonly onCardChange: (field: keyof CardValues, value: string) => void;
  readonly onBlur: (name: FieldName) => void;
  readonly onInstallmentsChange: (value: number) => void;
}

// The "Tarjeta" section. Card data is controlled by CardModal state and never reaches Redux.
export function CardSection({
  card,
  brand,
  installments,
  errorFor,
  numberRef,
  onCardChange,
  onBlur,
  onInstallmentsChange,
}: CardSectionProps) {
  const numberError = errorFor('number');
  const holderError = errorFor('holder');
  const expiryError = errorFor('expiry');
  const cvcError = errorFor('cvc');

  return (
    <section className={styles.section} aria-labelledby="card-section-title">
      <h3 id="card-section-title" className={styles.title}>
        Tarjeta
      </h3>

      <FormField name="number" label="Número de tarjeta" error={numberError}>
        <div className={styles.brandWrap}>
          <input
            {...fieldA11y('number', numberError)}
            ref={numberRef}
            className={`${formStyles.input} ${formStyles.inputWithBrand}`}
            type="text"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="0000 0000 0000 0000"
            value={card.number}
            onChange={(event) => onCardChange('number', event.target.value)}
            onBlur={() => onBlur('number')}
          />
          {brand === null ? null : <CardBrandLogo brand={brand} />}
        </div>
      </FormField>

      <FormField name="holder" label="Nombre del titular" error={holderError}>
        <input
          {...fieldA11y('holder', holderError)}
          className={formStyles.input}
          type="text"
          autoComplete="cc-name"
          value={card.holder}
          onChange={(event) => onCardChange('holder', event.target.value)}
          onBlur={() => onBlur('holder')}
        />
      </FormField>

      <div className={styles.row}>
        <FormField name="expiry" label="Vencimiento (MM/AA)" error={expiryError}>
          <input
            {...fieldA11y('expiry', expiryError)}
            className={formStyles.input}
            type="text"
            inputMode="numeric"
            autoComplete="cc-exp"
            placeholder="MM/AA"
            value={card.expiry}
            onChange={(event) => onCardChange('expiry', event.target.value)}
            onBlur={() => onBlur('expiry')}
          />
        </FormField>

        <FormField name="cvc" label="CVC" error={cvcError}>
          <input
            {...fieldA11y('cvc', cvcError)}
            className={formStyles.input}
            type="password"
            inputMode="numeric"
            autoComplete="cc-csc"
            maxLength={3}
            value={card.cvc}
            onChange={(event) => onCardChange('cvc', event.target.value)}
            onBlur={() => onBlur('cvc')}
          />
        </FormField>
      </div>

      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="field-installments">
          Cuotas
        </label>
        <select
          id="field-installments"
          className={formStyles.select}
          value={installments}
          onChange={(event) => onInstallmentsChange(Number(event.target.value))}
        >
          {INSTALLMENT_OPTIONS.map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
