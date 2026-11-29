import type { TransactionState } from '../transaction-slice';

export type StatusViewKind =
  'processing' | 'approved' | 'declined' | 'voided' | 'error' | 'stuck' | 'unavailable';

// `unavailable`: there is no transaction to show (not found, or step 4 without an id or an attempt).
export const REASON_PROVIDER_UNREACHABLE = 'PROVIDER_UNREACHABLE';
export const REASON_AMOUNT_MISMATCH = 'AMOUNT_MISMATCH';

// A Map, so a reason such as "constructor" never resolves to an inherited property.
const FIXED_REASON_MESSAGES: ReadonlyMap<string, string> = new Map([
  [
    REASON_PROVIDER_UNREACHABLE,
    'No pudimos comunicarnos con el procesador de pagos. No se realizó ningún cobro.',
  ],
  [
    REASON_AMOUNT_MISMATCH,
    'Detectamos una diferencia en el monto del pago, así que lo cancelamos. No se realizó ningún cobro.',
  ],
]);

export const GENERIC_REASON_MESSAGE = 'El pago no pudo completarse. Intenta de nuevo.';

const DEFAULT_MESSAGES: Readonly<Record<StatusViewKind, string>> = {
  processing: 'Estamos confirmando tu pago. No cierres esta página.',
  approved: 'Tu pedido quedó registrado. Gracias por tu compra.',
  declined: 'Tu pago fue rechazado. Puedes intentar de nuevo con otra tarjeta.',
  voided: 'Tu pago fue anulado. Puedes intentar de nuevo.',
  error: 'No pudimos procesar tu pago. Puedes intentar de nuevo.',
  stuck: 'Aún no tenemos la confirmación de tu pago. Puedes consultar de nuevo.',
  unavailable: 'No pudimos encontrar tu transacción.',
};

export const TITLES: Readonly<Record<StatusViewKind, string>> = {
  processing: 'Procesando tu pago',
  approved: 'Pago aprobado',
  declined: 'Pago rechazado',
  voided: 'Pago anulado',
  error: 'No pudimos procesar tu pago',
  stuck: 'Tu pago sigue en proceso',
  unavailable: 'No encontramos tu pago',
};

// Decides which variant to show. Only the transaction slice matters: the choice never depends on
// anything the shopper typed.
export function statusViewKind(state: TransactionState): StatusViewKind {
  if (state.pollState === 'not-found') {
    return 'unavailable';
  }
  if (state.status === 'APPROVED') {
    return 'approved';
  }
  if (state.status === 'DECLINED') {
    return 'declined';
  }
  if (state.status === 'VOIDED') {
    return 'voided';
  }
  if (state.status === 'ERROR') {
    return 'error';
  }
  if (state.pollState === 'stuck') {
    return state.id !== null || state.attempt !== null ? 'stuck' : 'unavailable';
  }
  return state.id === null ? 'unavailable' : 'processing';
}

// Only fixed Spanish copy is ever shown. `statusReason` is free text from the payment provider for
// some statuses, so any value that is not one of the two known codes gets the generic message and
// the raw text is never rendered.
export function statusMessage(kind: StatusViewKind, statusReason: string | null): string {
  const isFinalFailure = kind === 'declined' || kind === 'voided' || kind === 'error';
  if (!isFinalFailure || statusReason === null || statusReason === '') {
    return DEFAULT_MESSAGES[kind];
  }
  return FIXED_REASON_MESSAGES.get(statusReason) ?? GENERIC_REASON_MESSAGE;
}
