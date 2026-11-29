/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import type { AppConfig } from '../../../app/config';
import { useAppDispatch, useAppSelector } from '../../../app/hooks';
import type { PersistableState } from '../../../app/persistence/snapshot';
import { createAppStore, type AppStore } from '../../../app/store';
import type { CustomerDraft, DeliveryDraft } from '../../../shared/api/types';
import { initialCheckoutState, setStep } from '../checkout-slice';
import { CardModal } from './CardModal';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const API_BASE = 'https://api.test/api/v1';
const PAYMENT_URL = 'https://pay.test/v1';
const TOKENIZE_URL = `${PAYMENT_URL}/tokens/cards`;
const ACCEPTANCE_URL = `${API_BASE}/acceptance-tokens`;
const FEES_URL = `${API_BASE}/fees`;
const CUSTOMERS_URL = `${API_BASE}/customers`;
const STORAGE_KEY = 'checkout:v1';

const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: PAYMENT_URL,
  paymentPublicKey: 'pub_test_fake',
};

const VISA_NUMBER = '4242424242424242';
const VISA_SPACED = '4242 4242 4242 4242';
const CARD_CVC = '918';
const CARD_HOLDER = 'Carlos Quimbaya';
const CARD_TOKEN = 'tok_test_fake';

const CUSTOMER: CustomerDraft = {
  fullName: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  documentType: 'CC',
  documentNumber: '1234567890',
};

const DELIVERY: DeliveryDraft = {
  recipientName: 'Ana Pérez',
  phone: '3001234567',
  addressLine1: 'Calle 1 # 2-3',
  city: 'Bogotá',
  department: 'Bogotá D.C.',
};

const ACCEPTANCE_TOKENS = {
  acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
  acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
};

const FEES = { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 };

const CUSTOMER_RESPONSE = {
  ...CUSTOMER,
  id: '01HZX0000000000000000000CU',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const server = setupServer();

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  window.localStorage.clear();
  server.use(
    http.post(TOKENIZE_URL, () => HttpResponse.json({ data: { id: CARD_TOKEN } })),
    http.get(ACCEPTANCE_URL, () => HttpResponse.json(ACCEPTANCE_TOKENS)),
    http.get(FEES_URL, () => HttpResponse.json(FEES)),
    http.post(CUSTOMERS_URL, () => HttpResponse.json(CUSTOMER_RESPONSE, { status: 201 })),
  );
});

afterEach(() => {
  server.resetHandlers();
  document.body.style.overflow = '';
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.width = '';
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

// Opens the modal the way the product screen does: a "Comprar" button that moves to step 2.
function Opener() {
  const dispatch = useAppDispatch();
  const step = useAppSelector((state) => state.checkout.step);
  return (
    <>
      <button type="button" onClick={() => dispatch(setStep(2))}>
        Comprar
      </button>
      {step === 2 ? <CardModal /> : null}
    </>
  );
}

function renderModal(customer: CustomerDraft = CUSTOMER, delivery: DeliveryDraft = DELIVERY) {
  const preloaded: Partial<PersistableState> = {
    checkout: { ...initialCheckoutState, customer, delivery },
  };
  const store: AppStore = createAppStore(preloaded, CONFIG);
  render(
    <Provider store={store}>
      <Opener />
    </Provider>,
  );
  return store;
}

async function openModal(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Comprar' }));
  expect(screen.getByRole('dialog', { name: 'Datos de pago y entrega' })).toBeVisible();
}

// A month of the next year, always valid and within 15 years.
function futureExpiry(): string {
  const year = (new Date().getFullYear() + 1) % 100;
  return `12/${String(year).padStart(2, '0')}`;
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function continueButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: /Continuar|Validando tu tarjeta/,
  }) as HTMLButtonElement;
}

async function fillValidCard(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.type(field('Número de tarjeta'), VISA_NUMBER);
  await user.type(field('Nombre del titular'), CARD_HOLDER);
  await user.type(field('Vencimiento (MM/AA)'), futureExpiry().replace('/', ''));
  await user.type(field('CVC'), CARD_CVC);
}

describe('CardModal', () => {
  describe('opening and layout', () => {
    it('shows the "Tarjeta" and "Entrega" sections with the dialog name', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      expect(screen.getByRole('heading', { name: 'Tarjeta' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'Entrega' })).toBeVisible();
      expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    });

    it('moves focus to the card number field on open', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      expect(field('Número de tarjeta')).toHaveFocus();
    });

    it('sets the input modes and types the card fields as the spec requires', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      expect(field('Número de tarjeta')).toHaveAttribute('inputmode', 'numeric');
      expect(field('Vencimiento (MM/AA)')).toHaveAttribute('inputmode', 'numeric');
      expect(field('CVC')).toHaveAttribute('inputmode', 'numeric');
      expect(field('CVC')).toHaveAttribute('type', 'password');
      expect(field('CVC')).toHaveAttribute('maxlength', '3');
      expect(field('Número de tarjeta')).toHaveAttribute('autocomplete', 'cc-number');
    });

    it('offers installments from 1 to 36 with 1 selected by default', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      const select = field('Cuotas') as unknown as HTMLSelectElement;
      expect(select.value).toBe('1');
      expect(within(select).getAllByRole('option')).toHaveLength(36);
    });

    it('scrolls the page behind the modal under lock and restores it on close', async () => {
      const user = userEvent.setup();
      renderModal();
      document.body.style.overflow = 'scroll';
      await openModal(user);

      expect(document.body.style.overflow).toBe('hidden');

      await user.click(screen.getByRole('button', { name: 'Cerrar' }));

      expect(document.body.style.overflow).toBe('scroll');
    });
    it('fixes the body at the current offset under lock and scrolls back on close', async () => {
      const user = userEvent.setup();
      const scrollTo = jest.fn();
      const originalScrollTo = window.scrollTo;
      const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 });
      window.scrollTo = scrollTo;
      try {
        renderModal();
        await openModal(user);
        expect(document.body.style.position).toBe('fixed');
        expect(document.body.style.top).toBe('-240px');
        expect(document.body.style.width).toBe('100%');
        await user.click(screen.getByRole('button', { name: 'Cerrar' }));
        expect(document.body.style.position).toBe('');
        expect(document.body.style.top).toBe('');
        expect(scrollTo).toHaveBeenCalledWith(0, 240);
      } finally {
        window.scrollTo = originalScrollTo;
        if (originalScrollY === undefined) {
          Reflect.deleteProperty(window, 'scrollY');
        } else {
          Object.defineProperty(window, 'scrollY', originalScrollY);
        }
      }
    });

    it('renders the saved customer and delivery data with the card fields empty', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      expect(field('Nombre completo')).toHaveValue('Ana Pérez');
      expect(field('Correo electrónico')).toHaveValue('ana@example.com');
      expect(field('Número de documento')).toHaveValue('1234567890');
      expect(field('Ciudad')).toHaveValue('Bogotá');
      expect(field('Número de tarjeta')).toHaveValue('');
      expect(field('CVC')).toHaveValue('');
      expect(field('Vencimiento (MM/AA)')).toHaveValue('');
    });
  });

  describe('closing', () => {
    it('closes with Esc, returns to step 1 and gives focus back to the opener', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);

      await user.keyboard('{Escape}');

      expect(store.getState().checkout.step).toBe(1);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Comprar' })).toHaveFocus();
    });

    it('closes with the close button and returns focus to the opener', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);

      await user.click(screen.getByRole('button', { name: 'Cerrar' }));

      expect(store.getState().checkout.step).toBe(1);
      expect(screen.getByRole('button', { name: 'Comprar' })).toHaveFocus();
    });

    it('keeps the customer data after closing, so the next open still has it', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);
      await user.click(screen.getByRole('button', { name: 'Cerrar' }));

      expect(store.getState().checkout.customer.fullName).toBe('Ana Pérez');
    });
  });

  describe('focus trap', () => {
    it('wraps Tab from the last control to the first one', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      act(() => continueButton().focus());
      await user.tab();

      expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveFocus();
    });

    it('wraps Shift+Tab from the first control to the last one', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      act(() => screen.getByRole('button', { name: 'Cerrar' }).focus());
      await user.tab({ shift: true });

      expect(continueButton()).toHaveFocus();
    });
  });

  describe('input masks', () => {
    it('groups the card number in blocks of four', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), VISA_NUMBER);

      expect(field('Número de tarjeta')).toHaveValue(VISA_SPACED);
    });

    it('inserts the slash in the expiry and keeps only digits', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Vencimiento (MM/AA)'), '12a30');

      expect(field('Vencimiento (MM/AA)')).toHaveValue('12/30');
    });

    it('keeps only three digits in the CVC', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('CVC'), 'a1234');

      expect(field('CVC')).toHaveValue('123');
    });
  });

  describe('brand logo', () => {
    it('shows the VISA logo from the public folder for a VISA number', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), VISA_NUMBER);

      const logo = screen.getByRole('img', { name: 'VISA' });
      expect(logo).toHaveAttribute('src', '/icons/visa.svg');
    });

    it('shows the MasterCard logo for a MasterCard number', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), '5555555555554444');

      expect(screen.getByRole('img', { name: 'MasterCard' })).toHaveAttribute(
        'src',
        '/icons/mastercard.svg',
      );
    });

    it('shows no logo while the brand is not detected', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), '42');

      expect(screen.queryByRole('img')).toBeNull();
    });
  });

  describe('validation timing', () => {
    it('shows no error while the first character is typed', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), '4');

      expect(screen.queryByText('El número de tarjeta está incompleto.')).toBeNull();
      expect(field('Número de tarjeta')).not.toHaveAttribute('aria-invalid', 'true');
    });

    it('shows the error on blur, and links it to the input', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), '4');
      await user.tab();

      expect(screen.getByText('El número de tarjeta está incompleto.')).toBeVisible();
      expect(field('Número de tarjeta')).toHaveAttribute('aria-invalid', 'true');
      expect(field('Número de tarjeta')).toHaveAttribute('aria-describedby', 'field-number-error');
    });

    it('rejects an AMEX number and a Luhn failure with their own messages', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Número de tarjeta'), '371449635398431');
      await user.tab();
      expect(screen.getByText('Solo aceptamos tarjetas VISA o MasterCard.')).toBeVisible();

      await user.clear(field('Número de tarjeta'));
      await user.type(field('Número de tarjeta'), '4242424242424241');
      await user.tab();
      expect(screen.getByText('El número de tarjeta no es válido.')).toBeVisible();
    });

    it('rejects an expired expiry on blur', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Vencimiento (MM/AA)'), '0120');
      await user.tab();

      expect(screen.getByText('Revisa la fecha de vencimiento (MM/AA).')).toBeVisible();
    });

    it('rejects a holder name with digits on blur', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.type(field('Nombre del titular'), 'Ana 123');
      await user.tab();

      expect(
        screen.getByText('El nombre del titular debe tener entre 5 y 50 letras.'),
      ).toBeVisible();
    });

    it('shows no error when an empty field only loses focus', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.click(field('CVC'));
      await user.tab();

      expect(screen.queryByText('Ingresa el CVC.')).toBeNull();
      expect(field('CVC')).not.toHaveAttribute('aria-invalid', 'true');
    });

    it('explains an empty card field when the form is submitted', async () => {
      const user = userEvent.setup();
      renderModal();
      await openModal(user);

      await user.click(field('CVC'));
      await user.tab();
      await user.click(screen.getByRole('button', { name: 'Continuar' }));

      expect(screen.getByText('Ingresa el CVC.')).toBeVisible();
    });
  });

  describe('editing customer and delivery data', () => {
    it('stores each customer and delivery change in Redux', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);

      await user.clear(field('Nombre completo'));
      await user.type(field('Nombre completo'), 'Luisa Gómez');
      await user.selectOptions(field('Tipo de documento'), 'NIT');
      await user.type(field('Ciudad'), ' Norte');

      expect(store.getState().checkout.customer.fullName).toBe('Luisa Gómez');
      expect(store.getState().checkout.customer.documentType).toBe('NIT');
      expect(store.getState().checkout.delivery.city).toBe('Bogotá Norte');
    });

    it('stores the department and the optional fields', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);

      await user.selectOptions(field('Departamento'), 'Antioquia');
      await user.type(field('Complemento (opcional)'), 'Apto 4');
      await user.type(field('Código postal (opcional)'), '050001');

      expect(store.getState().checkout.delivery.department).toBe('Antioquia');
      expect(store.getState().checkout.delivery.addressLine2).toBe('Apto 4');
      expect(store.getState().checkout.delivery.postalCode).toBe('050001');
    });

    it('marks the department as required on submit when it is not chosen', async () => {
      const user = userEvent.setup();
      renderModal(CUSTOMER, { ...DELIVERY, department: '' });
      await openModal(user);

      await user.click(field('Departamento'));
      await user.tab();
      expect(screen.queryByText('Elige un departamento.')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Continuar' }));
      expect(screen.getByText('Elige un departamento.')).toBeVisible();
    });
  });

  describe('customer and delivery inputs', () => {
    it('shows the blur error of every customer and delivery input', async () => {
      const user = userEvent.setup();
      renderModal(
        { ...CUSTOMER, fullName: '', email: '', phone: '', documentNumber: '' },
        { ...DELIVERY, recipientName: '', phone: '', addressLine1: '', city: '', postalCode: '' },
      );
      await openModal(user);

      const cases: Array<[string, string, string]> = [
        ['Nombre completo', 'A', 'El nombre debe tener entre 3 y 80 caracteres.'],
        ['Correo electrónico', 'correo', 'Revisa el correo electrónico.'],
        ['Celular', '2001', 'El celular debe tener 10 dígitos y empezar por 3.'],
        ['Número de documento', '1', 'Revisa el número de documento.'],
        ['Nombre de quien recibe', 'A', 'El nombre debe tener entre 3 y 80 caracteres.'],
        ['Celular de quien recibe', '2', 'El celular debe tener 10 dígitos y empezar por 3.'],
        ['Dirección', 'x', 'La dirección debe tener entre 5 y 120 caracteres.'],
        [
          'Complemento (opcional)',
          'x'.repeat(61),
          'El complemento no puede tener más de 60 caracteres.',
        ],
        ['Ciudad', 'B', 'La ciudad debe tener entre 2 y 60 caracteres.'],
        ['Código postal (opcional)', '12', 'El código postal tiene 6 dígitos.'],
      ];
      for (const [label, value, message] of cases) {
        await user.type(field(label), value);
        await user.tab();
        expect(within(field(label).closest('div') as HTMLElement).getByText(message)).toBeVisible();
      }
    });

    it('lets the shopper change the document type', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);

      await user.selectOptions(field('Tipo de documento'), 'PP');

      expect(store.getState().checkout.customer.documentType).toBe('PP');
    });
  });

  describe('submit with invalid fields', () => {
    it('sends no request, shows every card error and focuses the first invalid field', async () => {
      const user = userEvent.setup();
      const requests: string[] = [];
      server.events.on('request:start', ({ request }) => {
        requests.push(request.url);
      });
      const store = renderModal();
      await openModal(user);

      await user.click(continueButton());

      expect(requests).toEqual([]);
      expect(store.getState().checkout.step).toBe(2);
      expect(screen.getByText('Ingresa el número de tu tarjeta.')).toBeVisible();
      expect(screen.getByText('Ingresa el nombre del titular.')).toBeVisible();
      expect(screen.getByText('Ingresa la fecha de vencimiento (MM/AA).')).toBeVisible();
      expect(screen.getByText('Ingresa el CVC.')).toBeVisible();
      expect(field('Número de tarjeta')).toHaveFocus();
      server.events.removeAllListeners();
    });

    it('focuses a delivery field when only the delivery data is invalid', async () => {
      const user = userEvent.setup();
      renderModal(CUSTOMER, { ...DELIVERY, addressLine1: 'x' });
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      expect(screen.getByText('La dirección debe tener entre 5 y 120 caracteres.')).toBeVisible();
      expect(field('Dirección')).toHaveFocus();
    });

    it('ignores a second submit while the first one is still pending', async () => {
      const user = userEvent.setup();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post(TOKENIZE_URL, async () => {
          await gate;
          return HttpResponse.json({ data: { id: CARD_TOKEN } });
        }),
      );
      let tokenRequests = 0;
      server.events.on('request:start', ({ request }) => {
        if (request.url === TOKENIZE_URL) {
          tokenRequests += 1;
        }
      });
      renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());
      fireEvent.submit(continueButton().closest('form') as HTMLFormElement);
      release();

      await waitFor(() => expect(tokenRequests).toBe(1));
      server.events.removeAllListeners();
    });
  });

  describe('submit with valid fields', () => {
    it('tokenizes the card, stores the token and moves to step 3', async () => {
      const user = userEvent.setup();
      const bodies: unknown[] = [];
      server.use(
        http.post(TOKENIZE_URL, async ({ request }) => {
          bodies.push(await request.json());
          return HttpResponse.json({ data: { id: CARD_TOKEN } });
        }),
      );
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      await waitFor(() => expect(store.getState().checkout.step).toBe(3));
      expect(store.getState().checkout.cardToken).toBe(CARD_TOKEN);
      expect(store.getState().checkout.cardSummary).toEqual({ brand: 'VISA', lastFour: '4242' });
      expect(bodies).toEqual([
        {
          number: VISA_NUMBER,
          cvc: CARD_CVC,
          exp_month: '12',
          exp_year: futureExpiry().slice(3),
          card_holder: CARD_HOLDER,
        },
      ]);
    });

    it('sends the chosen number of installments with the submit', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);
      await user.selectOptions(field('Cuotas'), '36');

      await user.click(continueButton());

      await waitFor(() => expect(store.getState().checkout.step).toBe(3));
      expect(store.getState().checkout.installments).toBe(36);
    });

    it('disables the button and shows progress while the submit runs', async () => {
      const user = userEvent.setup();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post(TOKENIZE_URL, async () => {
          await gate;
          return HttpResponse.json({ data: { id: CARD_TOKEN } });
        }),
      );
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      expect(screen.getByRole('button', { name: 'Validando tu tarjeta…' })).toBeDisabled();
      release();
      await waitFor(() => expect(store.getState().checkout.step).toBe(3));
    });

    it('keeps the data in the modal state only: nothing card-related reaches storage or Redux', async () => {
      const user = userEvent.setup();
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      await waitFor(() => expect(store.getState().checkout.step).toBe(3));
      const stored = window.localStorage.getItem(STORAGE_KEY);
      expect(stored).not.toBeNull();
      expect(stored).not.toContain(VISA_NUMBER);
      // Matched as a quoted JSON value: the unquoted digits can appear inside the savedAt timestamp.
      expect(stored).not.toContain(`"${CARD_CVC}"`);
      expect(stored).not.toContain(CARD_HOLDER);
      expect(JSON.stringify(store.getState())).not.toContain(VISA_NUMBER);
      expect(JSON.stringify(store.getState())).not.toContain(CARD_CVC);
      expect(stored).not.toMatch(/"(number|cvc|expiry|holder|token|cardToken)"/);
    });
  });

  describe('submit failures', () => {
    it('shows the card rejection message, keeps number and expiry and clears the CVC', async () => {
      const user = userEvent.setup();
      server.use(
        http.post(TOKENIZE_URL, () => HttpResponse.json({ error: 'rejected' }, { status: 422 })),
      );
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      expect(await screen.findByRole('alert')).toHaveTextContent('Revisa los datos de tu tarjeta.');
      expect(store.getState().checkout.step).toBe(2);
      expect(field('Número de tarjeta')).toHaveValue(VISA_SPACED);
      expect(field('Vencimiento (MM/AA)')).toHaveValue(futureExpiry());
      expect(field('CVC')).toHaveValue('');
      expect(continueButton()).toBeEnabled();
    });

    it('shows a retryable message for a tokenization server error and succeeds on retry', async () => {
      const user = userEvent.setup();
      server.use(http.post(TOKENIZE_URL, () => HttpResponse.json({}, { status: 500 })));
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'No pudimos validar tu tarjeta. Intenta de nuevo.',
      );

      server.use(http.post(TOKENIZE_URL, () => HttpResponse.json({ data: { id: CARD_TOKEN } })));
      await user.type(field('CVC'), CARD_CVC);
      await user.click(continueButton());

      await waitFor(() => expect(store.getState().checkout.step).toBe(3));
    });

    it('shows the network message when the fees request cannot reach the server', async () => {
      const user = userEvent.setup();
      server.use(http.get(FEES_URL, () => HttpResponse.error()));
      const store = renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'No pudimos conectar con el servidor. Revisa tu conexión.',
      );
      expect(store.getState().checkout.step).toBe(2);
    });

    it('shows the mapped API message when the acceptance tokens request fails', async () => {
      const user = userEvent.setup();
      server.use(
        http.get(ACCEPTANCE_URL, () =>
          HttpResponse.json({ statusCode: 502, code: 'PAYMENT_PROVIDER_ERROR' }, { status: 502 }),
        ),
      );
      renderModal();
      await openModal(user);
      await fillValidCard(user);

      await user.click(continueButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'No pudimos procesar tu pago. Intenta de nuevo.',
      );
    });
  });
});
