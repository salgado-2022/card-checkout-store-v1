import type { CustomerDraft, DeliveryDraft } from '../../../shared/api/types';
import {
  FIELD_ORDER,
  fieldInputId,
  firstInvalidField,
  formatCardInput,
  formatExpiryInput,
  splitExpiry,
  validateForm,
  type CardValues,
  type FormValues,
} from './form-errors';

const REFERENCE = { year: 2030, month: 6 };

const VALID_CARD: CardValues = {
  number: '4242 4242 4242 4242',
  holder: 'Carlos Quimbaya',
  expiry: '12/31',
  cvc: '918',
};

const VALID_CUSTOMER: CustomerDraft = {
  fullName: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  documentType: 'CC',
  documentNumber: '1234567890',
};

const VALID_DELIVERY: DeliveryDraft = {
  recipientName: 'Ana Pérez',
  phone: '3001234567',
  addressLine1: 'Calle 1 # 2-3',
  city: 'Bogotá',
  department: 'Bogotá D.C.',
};

function valuesWith(
  card: Partial<CardValues> = {},
  customer: Partial<CustomerDraft> = {},
  delivery: Partial<DeliveryDraft> = {},
): FormValues {
  return {
    card: { ...VALID_CARD, ...card },
    customer: { ...VALID_CUSTOMER, ...customer },
    delivery: { ...VALID_DELIVERY, ...delivery },
  };
}

describe('validateForm', () => {
  it('reports no error for a complete valid form', () => {
    const errors = validateForm(valuesWith(), REFERENCE);

    expect(Object.values(errors).every((message) => message === undefined)).toBe(true);
    expect(firstInvalidField(errors)).toBeUndefined();
  });

  it('asks for the card number first when it is empty', () => {
    const errors = validateForm(valuesWith({ number: '' }), REFERENCE);

    expect(errors.number).toBe('Ingresa el número de tu tarjeta.');
    expect(firstInvalidField(errors)).toBe('number');
  });

  it('reports an incomplete card number', () => {
    expect(validateForm(valuesWith({ number: '4242 42' }), REFERENCE).number).toBe(
      'El número de tarjeta está incompleto.',
    );
  });

  it('rejects a card brand that is not VISA or MasterCard', () => {
    expect(validateForm(valuesWith({ number: '3714 496353 98431' }), REFERENCE).number).toBe(
      'Solo aceptamos tarjetas VISA o MasterCard.',
    );
  });

  it('rejects a VISA-looking number that fails the Luhn check', () => {
    expect(validateForm(valuesWith({ number: '4242 4242 4242 4241' }), REFERENCE).number).toBe(
      'El número de tarjeta no es válido.',
    );
  });

  it('accepts a MasterCard number', () => {
    expect(validateForm(valuesWith({ number: '5555 5555 5555 4444' }), REFERENCE).number).toBe(
      undefined,
    );
  });

  it('checks the holder name: empty, then invalid characters', () => {
    expect(validateForm(valuesWith({ holder: '' }), REFERENCE).holder).toBe(
      'Ingresa el nombre del titular.',
    );
    expect(validateForm(valuesWith({ holder: 'Ana 1' }), REFERENCE).holder).toBe(
      'El nombre del titular debe tener entre 5 y 50 letras.',
    );
  });

  it('checks the expiry: empty, invalid format and a past month', () => {
    expect(validateForm(valuesWith({ expiry: '' }), REFERENCE).expiry).toBe(
      'Ingresa la fecha de vencimiento (MM/AA).',
    );
    expect(validateForm(valuesWith({ expiry: '13/30' }), REFERENCE).expiry).toBe(
      'Revisa la fecha de vencimiento (MM/AA).',
    );
    expect(validateForm(valuesWith({ expiry: '05/30' }), REFERENCE).expiry).toBe(
      'Revisa la fecha de vencimiento (MM/AA).',
    );
  });

  it('checks the CVC: empty, then not three digits', () => {
    expect(validateForm(valuesWith({ cvc: '' }), REFERENCE).cvc).toBe('Ingresa el CVC.');
    expect(validateForm(valuesWith({ cvc: '12' }), REFERENCE).cvc).toBe('El CVC tiene 3 dígitos.');
  });

  it('checks the customer name, email, phone and document of the chosen type', () => {
    const errors = validateForm(
      valuesWith(
        {},
        {
          fullName: '',
          email: 'x',
          phone: '2001234567',
          documentType: 'NIT',
          documentNumber: '12',
        },
      ),
      REFERENCE,
    );

    expect(errors['customer.fullName']).toBe('Ingresa tu nombre completo.');
    expect(errors['customer.email']).toBe('Revisa el correo electrónico.');
    expect(errors['customer.phone']).toBe('El celular debe tener 10 dígitos y empezar por 3.');
    expect(errors['customer.documentNumber']).toBe('Revisa el número de documento.');
  });

  it('asks for the customer email and document when they are empty', () => {
    const errors = validateForm(valuesWith({}, { email: '', documentNumber: '' }), REFERENCE);

    expect(errors['customer.email']).toBe('Ingresa tu correo electrónico.');
    expect(errors['customer.documentNumber']).toBe('Ingresa tu número de documento.');
  });

  it('checks the recipient name and the delivery phone', () => {
    const errors = validateForm(valuesWith({}, {}, { recipientName: '', phone: '' }), REFERENCE);

    expect(errors['delivery.recipientName']).toBe('Ingresa el nombre de quien recibe.');
    expect(errors['delivery.phone']).toBe('Ingresa el celular de quien recibe.');
  });

  it('checks the address line, city and department', () => {
    const errors = validateForm(
      valuesWith({}, {}, { addressLine1: '', city: 'B', department: 'Narnia' }),
      REFERENCE,
    );

    expect(errors['delivery.addressLine1']).toBe('Ingresa la dirección.');
    expect(errors['delivery.city']).toBe('La ciudad debe tener entre 2 y 60 caracteres.');
    expect(errors['delivery.department']).toBe('Elige un departamento de la lista.');
  });

  it('asks for a department when none is chosen', () => {
    expect(
      validateForm(valuesWith({}, {}, { department: '' }), REFERENCE)['delivery.department'],
    ).toBe('Elige un departamento.');
  });

  it('treats the optional delivery fields as valid when they are empty or absent', () => {
    const errors = validateForm(
      valuesWith({}, {}, { addressLine2: '', postalCode: '' }),
      REFERENCE,
    );
    const absent = validateForm(valuesWith(), REFERENCE);

    expect(errors['delivery.addressLine2']).toBeUndefined();
    expect(errors['delivery.postalCode']).toBeUndefined();
    expect(absent['delivery.addressLine2']).toBeUndefined();
    expect(absent['delivery.postalCode']).toBeUndefined();
  });

  it('rejects an optional complement over 60 characters and a postal code that is not 6 digits', () => {
    const errors = validateForm(
      valuesWith({}, {}, { addressLine2: 'x'.repeat(61), postalCode: '12345' }),
      REFERENCE,
    );

    expect(errors['delivery.addressLine2']).toBe(
      'El complemento no puede tener más de 60 caracteres.',
    );
    expect(errors['delivery.postalCode']).toBe('El código postal tiene 6 dígitos.');
  });
});

describe('firstInvalidField', () => {
  it('follows the on-screen order, not the order of the error object', () => {
    expect(firstInvalidField({ 'delivery.city': 'x', cvc: 'y', 'customer.email': 'z' })).toBe(
      'cvc',
    );
    expect(firstInvalidField({ 'delivery.city': 'x' })).toBe('delivery.city');
  });

  it('is undefined when no field has an error', () => {
    expect(firstInvalidField({})).toBeUndefined();
  });

  it('lists every field exactly once in the screen order', () => {
    expect(new Set(FIELD_ORDER).size).toBe(FIELD_ORDER.length);
    expect(FIELD_ORDER[0]).toBe('number');
  });
});

describe('fieldInputId', () => {
  it('turns a dotted field name into a valid element id', () => {
    expect(fieldInputId('number')).toBe('field-number');
    expect(fieldInputId('customer.fullName')).toBe('field-customer-fullName');
  });
});

describe('splitExpiry', () => {
  it('splits MM/AA into month and year', () => {
    expect(splitExpiry('12/30')).toEqual({ expMonth: '12', expYear: '30' });
  });

  it('returns empty parts when the slash is missing', () => {
    expect(splitExpiry('1230')).toEqual({ expMonth: '1230', expYear: '' });
    expect(splitExpiry('')).toEqual({ expMonth: '', expYear: '' });
  });
});

describe('formatExpiryInput', () => {
  it('keeps two or fewer digits as they are', () => {
    expect(formatExpiryInput('1')).toBe('1');
    expect(formatExpiryInput('12')).toBe('12');
  });

  it('inserts the slash after the month and drops letters and extra digits', () => {
    expect(formatExpiryInput('1230')).toBe('12/30');
    expect(formatExpiryInput('12/3a0')).toBe('12/30');
    expect(formatExpiryInput('123456')).toBe('12/34');
  });
});

describe('formatCardInput', () => {
  it('groups the number, cuts the CVC at 3 digits, and keeps holder text as typed', () => {
    expect(formatCardInput('number', '4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardInput('cvc', '12a34')).toBe('123');
    expect(formatCardInput('holder', 'Ñandú 2')).toBe('Ñandú 2');
    expect(formatCardInput('expiry', '1230')).toBe('12/30');
  });
});
