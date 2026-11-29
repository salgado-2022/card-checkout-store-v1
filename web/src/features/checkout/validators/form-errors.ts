import type { CustomerDraft, DeliveryDraft, DocumentType } from '../../../shared/api/types';
import { detectBrand } from './card-brand';
import { cardDigits, groupCardNumber } from './card-mask';
import { isValidCardHolder } from './card-holder';
import { isValidCvc } from './cvc';
import { isValidExpiry, type YearMonth } from './expiry';
import { passesLuhn } from './luhn';
import { isValidDocumentNumber } from './document-number';
import {
  isValidAddressLine1,
  isValidAddressLine2,
  isValidCity,
  isValidPostalCode,
} from './address';
import { isValidDepartment } from './departments';
import { isValidEmail, isValidFullName, isValidPhone } from './contact';

// Every input of the card and delivery modal. The order is the order on screen: the first invalid
// field in this list is the one that receives focus after a failed submit.
export type FieldName =
  | 'number'
  | 'holder'
  | 'expiry'
  | 'cvc'
  | 'customer.fullName'
  | 'customer.email'
  | 'customer.phone'
  | 'customer.documentNumber'
  | 'delivery.recipientName'
  | 'delivery.phone'
  | 'delivery.addressLine1'
  | 'delivery.addressLine2'
  | 'delivery.city'
  | 'delivery.department'
  | 'delivery.postalCode';

export const FIELD_ORDER: readonly FieldName[] = [
  'number',
  'holder',
  'expiry',
  'cvc',
  'customer.fullName',
  'customer.email',
  'customer.phone',
  'customer.documentNumber',
  'delivery.recipientName',
  'delivery.phone',
  'delivery.addressLine1',
  'delivery.addressLine2',
  'delivery.city',
  'delivery.department',
  'delivery.postalCode',
];

export type FieldErrors = Partial<Record<FieldName, string>>;

// Card fields as typed. The number is kept grouped, as shown in the input.
export interface CardValues {
  readonly number: string;
  readonly holder: string;
  readonly expiry: string;
  readonly cvc: string;
}

export interface FormValues {
  readonly card: CardValues;
  readonly customer: CustomerDraft;
  readonly delivery: DeliveryDraft;
}

const MIN_CARD_DIGITS = 13;
const CVC_FIELD_MAX_LENGTH = 3;
const EXPIRY_DIGITS = 4;

// Returns the message for an empty value, the message for an invalid one, or undefined when valid.
function check(
  value: string,
  isValid: (value: string) => boolean,
  messages: { readonly empty: string; readonly invalid: string },
): string | undefined {
  if (value === '') {
    return messages.empty;
  }
  return isValid(value) ? undefined : messages.invalid;
}

// For optional fields: an empty value is valid, anything else must pass the rule.
function checkOptional(
  value: string,
  isValid: (value: string) => boolean,
  invalid: string,
): string | undefined {
  return isValid(value) ? undefined : invalid;
}

function cardNumberError(value: string): string | undefined {
  const digits = cardDigits(value);
  if (digits === '') {
    return 'Ingresa el número de tu tarjeta.';
  }
  if (digits.length < MIN_CARD_DIGITS) {
    return 'El número de tarjeta está incompleto.';
  }
  if (detectBrand(digits) === null) {
    return 'Solo aceptamos tarjetas VISA o MasterCard.';
  }
  return passesLuhn(digits) ? undefined : 'El número de tarjeta no es válido.';
}

function validateCard(card: CardValues, referenceMonth: YearMonth): FieldErrors {
  return {
    number: cardNumberError(card.number),
    holder: check(card.holder, isValidCardHolder, {
      empty: 'Ingresa el nombre del titular.',
      invalid: 'El nombre del titular debe tener entre 5 y 50 letras.',
    }),
    expiry: check(card.expiry, (value) => isValidExpiry(value, referenceMonth), {
      empty: 'Ingresa la fecha de vencimiento (MM/AA).',
      invalid: 'Revisa la fecha de vencimiento (MM/AA).',
    }),
    cvc: check(card.cvc, isValidCvc, {
      empty: 'Ingresa el CVC.',
      invalid: 'El CVC tiene 3 dígitos.',
    }),
  };
}

const PHONE_MESSAGES = {
  empty: 'Ingresa tu número de celular.',
  invalid: 'El celular debe tener 10 dígitos y empezar por 3.',
};

const FULL_NAME_MESSAGES = {
  empty: 'Ingresa tu nombre completo.',
  invalid: 'El nombre debe tener entre 3 y 80 caracteres.',
};

function validateCustomer(customer: CustomerDraft): FieldErrors {
  return {
    'customer.fullName': check(customer.fullName, isValidFullName, FULL_NAME_MESSAGES),
    'customer.email': check(customer.email, isValidEmail, {
      empty: 'Ingresa tu correo electrónico.',
      invalid: 'Revisa el correo electrónico.',
    }),
    'customer.phone': check(customer.phone, isValidPhone, PHONE_MESSAGES),
    'customer.documentNumber': check(
      customer.documentNumber,
      (value) => isValidDocumentNumber(customer.documentType as DocumentType, value),
      {
        empty: 'Ingresa tu número de documento.',
        invalid: 'Revisa el número de documento.',
      },
    ),
  };
}

function validateDelivery(delivery: DeliveryDraft): FieldErrors {
  return {
    'delivery.recipientName': check(delivery.recipientName, isValidFullName, {
      empty: 'Ingresa el nombre de quien recibe.',
      invalid: 'El nombre debe tener entre 3 y 80 caracteres.',
    }),
    'delivery.phone': check(delivery.phone, isValidPhone, {
      empty: 'Ingresa el celular de quien recibe.',
      invalid: PHONE_MESSAGES.invalid,
    }),
    'delivery.addressLine1': check(delivery.addressLine1, isValidAddressLine1, {
      empty: 'Ingresa la dirección.',
      invalid: 'La dirección debe tener entre 5 y 120 caracteres.',
    }),
    'delivery.addressLine2': checkOptional(
      delivery.addressLine2 ?? '',
      isValidAddressLine2,
      'El complemento no puede tener más de 60 caracteres.',
    ),
    'delivery.city': check(delivery.city, isValidCity, {
      empty: 'Ingresa la ciudad.',
      invalid: 'La ciudad debe tener entre 2 y 60 caracteres.',
    }),
    'delivery.department': check(delivery.department, isValidDepartment, {
      empty: 'Elige un departamento.',
      invalid: 'Elige un departamento de la lista.',
    }),
    'delivery.postalCode': checkOptional(
      delivery.postalCode ?? '',
      isValidPostalCode,
      'El código postal tiene 6 dígitos.',
    ),
  };
}

// Checks every field of the modal. Keys with no error are undefined, so only failing fields have
// a message.
export function validateForm(values: FormValues, referenceMonth: YearMonth): FieldErrors {
  return {
    ...validateCard(values.card, referenceMonth),
    ...validateCustomer(values.customer),
    ...validateDelivery(values.delivery),
  };
}

export function firstInvalidField(errors: FieldErrors): FieldName | undefined {
  return FIELD_ORDER.find((name) => errors[name] !== undefined);
}

// Id of the input for a field. The error text uses the same name with an "-error" suffix.
export function fieldInputId(name: FieldName): string {
  return `field-${name.replace('.', '-')}`;
}

// Splits an expiry in MM/AA into its two parts. An input that is not complete yields empty parts,
// which the validator rejects before this is used.
export function splitExpiry(expiry: string): { expMonth: string; expYear: string } {
  const [expMonth = '', expYear = ''] = expiry.split('/');
  return { expMonth, expYear };
}

// Keeps only digits in the expiry and inserts the slash after the month, as the user types.
export function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, EXPIRY_DIGITS);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

// Applies the input mask of one card field while the user types. The holder is kept as typed.
export function formatCardInput(field: keyof CardValues, raw: string): string {
  switch (field) {
    case 'number':
      return groupCardNumber(raw);
    case 'expiry':
      return formatExpiryInput(raw);
    case 'cvc':
      return raw.replace(/\D/g, '').slice(0, CVC_FIELD_MAX_LENGTH);
    case 'holder':
      return raw;
  }
}
