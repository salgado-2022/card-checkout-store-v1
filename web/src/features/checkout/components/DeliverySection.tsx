import type { CustomerDraft, DeliveryDraft } from '../../../shared/api/types';
import fieldStyles from '../../../shared/ui/field.module.css';
import { COLOMBIA_DEPARTMENTS } from '../validators/departments';
import type { FieldName } from '../validators/form-errors';
import { FormField, controlClassName, fieldA11y } from './FormField';
import formStyles from './FormFields.module.css';
import styles from './DeliverySection.module.css';

const DOCUMENT_TYPE_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['CC', 'Cédula de ciudadanía'],
  ['CE', 'Cédula de extranjería'],
  ['NIT', 'NIT'],
  ['PP', 'Pasaporte'],
];

export interface DeliverySectionProps {
  readonly customer: CustomerDraft;
  readonly delivery: DeliveryDraft;
  readonly errorFor: (name: FieldName) => string | undefined;
  readonly onCustomerChange: (field: keyof CustomerDraft, value: string) => void;
  readonly onDeliveryChange: (field: keyof DeliveryDraft, value: string) => void;
  readonly onBlur: (name: FieldName) => void;
}

// The "Entrega" section: the customer's contact and document, then the delivery address.
// Both groups are stored in Redux as the user types, so a refresh keeps them.
export function DeliverySection({
  customer,
  delivery,
  errorFor,
  onCustomerChange,
  onDeliveryChange,
  onBlur,
}: DeliverySectionProps) {
  return (
    <section className={styles.section} aria-labelledby="delivery-section-title">
      <h3 id="delivery-section-title" className={styles.title}>
        Entrega
      </h3>
      <h4 className={styles.subtitle}>Datos del cliente</h4>
      <FormField
        name="customer.fullName"
        label="Nombre completo"
        error={errorFor('customer.fullName')}
      >
        <input
          {...fieldA11y('customer.fullName', errorFor('customer.fullName'))}
          className={controlClassName(fieldStyles.input, errorFor('customer.fullName'))}
          type="text"
          autoComplete="name"
          value={customer.fullName}
          onChange={(event) => onCustomerChange('fullName', event.target.value)}
          onBlur={() => onBlur('customer.fullName')}
        />
      </FormField>
      <FormField
        name="customer.email"
        label="Correo electrónico"
        error={errorFor('customer.email')}
      >
        <input
          {...fieldA11y('customer.email', errorFor('customer.email'))}
          className={controlClassName(fieldStyles.input, errorFor('customer.email'))}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={customer.email}
          onChange={(event) => onCustomerChange('email', event.target.value)}
          onBlur={() => onBlur('customer.email')}
        />
      </FormField>
      <FormField name="customer.phone" label="Celular" error={errorFor('customer.phone')}>
        <input
          {...fieldA11y('customer.phone', errorFor('customer.phone'))}
          className={controlClassName(fieldStyles.input, errorFor('customer.phone'))}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={customer.phone}
          onChange={(event) => onCustomerChange('phone', event.target.value)}
          onBlur={() => onBlur('customer.phone')}
        />
      </FormField>
      <div className={formStyles.field}>
        <label className={fieldStyles.label} htmlFor="field-customer-documentType">
          Tipo de documento
        </label>
        <select
          id="field-customer-documentType"
          className={fieldStyles.select}
          value={customer.documentType}
          onChange={(event) => onCustomerChange('documentType', event.target.value)}
        >
          {DOCUMENT_TYPE_LABELS.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <FormField
        name="customer.documentNumber"
        label="Número de documento"
        error={errorFor('customer.documentNumber')}
      >
        <input
          {...fieldA11y('customer.documentNumber', errorFor('customer.documentNumber'))}
          className={controlClassName(fieldStyles.input, errorFor('customer.documentNumber'))}
          type="text"
          inputMode="text"
          autoComplete="off"
          value={customer.documentNumber}
          onChange={(event) => onCustomerChange('documentNumber', event.target.value)}
          onBlur={() => onBlur('customer.documentNumber')}
        />
      </FormField>
      <h4 className={styles.subtitle}>Dirección de entrega</h4>
      <FormField
        name="delivery.recipientName"
        label="Nombre de quien recibe"
        error={errorFor('delivery.recipientName')}
      >
        <input
          {...fieldA11y('delivery.recipientName', errorFor('delivery.recipientName'))}
          className={controlClassName(fieldStyles.input, errorFor('delivery.recipientName'))}
          type="text"
          autoComplete="off"
          value={delivery.recipientName}
          onChange={(event) => onDeliveryChange('recipientName', event.target.value)}
          onBlur={() => onBlur('delivery.recipientName')}
        />
      </FormField>
      <FormField
        name="delivery.phone"
        label="Celular de quien recibe"
        error={errorFor('delivery.phone')}
      >
        <input
          {...fieldA11y('delivery.phone', errorFor('delivery.phone'))}
          className={controlClassName(fieldStyles.input, errorFor('delivery.phone'))}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={delivery.phone}
          onChange={(event) => onDeliveryChange('phone', event.target.value)}
          onBlur={() => onBlur('delivery.phone')}
        />
      </FormField>
      <FormField
        name="delivery.addressLine1"
        label="Dirección"
        error={errorFor('delivery.addressLine1')}
      >
        <input
          {...fieldA11y('delivery.addressLine1', errorFor('delivery.addressLine1'))}
          className={controlClassName(fieldStyles.input, errorFor('delivery.addressLine1'))}
          type="text"
          autoComplete="address-line1"
          value={delivery.addressLine1}
          onChange={(event) => onDeliveryChange('addressLine1', event.target.value)}
          onBlur={() => onBlur('delivery.addressLine1')}
        />
      </FormField>
      <FormField
        name="delivery.addressLine2"
        label="Complemento (opcional)"
        error={errorFor('delivery.addressLine2')}
      >
        <input
          {...fieldA11y('delivery.addressLine2', errorFor('delivery.addressLine2'))}
          className={controlClassName(fieldStyles.input, errorFor('delivery.addressLine2'))}
          type="text"
          autoComplete="address-line2"
          value={delivery.addressLine2 ?? ''}
          onChange={(event) => onDeliveryChange('addressLine2', event.target.value)}
          onBlur={() => onBlur('delivery.addressLine2')}
        />
      </FormField>
      <div className={styles.row}>
        <FormField name="delivery.city" label="Ciudad" error={errorFor('delivery.city')}>
          <input
            {...fieldA11y('delivery.city', errorFor('delivery.city'))}
            className={controlClassName(fieldStyles.input, errorFor('delivery.city'))}
            type="text"
            autoComplete="address-level2"
            value={delivery.city}
            onChange={(event) => onDeliveryChange('city', event.target.value)}
            onBlur={() => onBlur('delivery.city')}
          />
        </FormField>
        <FormField
          name="delivery.department"
          label="Departamento"
          error={errorFor('delivery.department')}
        >
          <select
            {...fieldA11y('delivery.department', errorFor('delivery.department'))}
            className={controlClassName(fieldStyles.select, errorFor('delivery.department'))}
            autoComplete="address-level1"
            value={delivery.department}
            onChange={(event) => onDeliveryChange('department', event.target.value)}
            onBlur={() => onBlur('delivery.department')}
          >
            <option value="">Elige un departamento</option>
            {COLOMBIA_DEPARTMENTS.map((department) => (
              <option key={department} value={department}>
                {department}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      <FormField
        name="delivery.postalCode"
        label="Código postal (opcional)"
        error={errorFor('delivery.postalCode')}
      >
        <input
          {...fieldA11y('delivery.postalCode', errorFor('delivery.postalCode'))}
          className={controlClassName(fieldStyles.input, errorFor('delivery.postalCode'))}
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          value={delivery.postalCode ?? ''}
          onChange={(event) => onDeliveryChange('postalCode', event.target.value)}
          onBlur={() => onBlur('delivery.postalCode')}
        />
      </FormField>
    </section>
  );
}
