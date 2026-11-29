import type { CheckoutState } from '../../features/checkout/checkout-slice';
import type { ProductState } from '../../features/product/product-slice';
import type { TransactionState } from '../../features/transaction/transaction-slice';
import type { PersistedSnapshotV1 } from './storage-schema';

// The slices the snapshot is built from and restored into.
export interface PersistableState {
  readonly product: ProductState;
  readonly checkout: CheckoutState;
  readonly transaction: TransactionState;
}

// The only place that builds a snapshot. The whitelist is total: it names every persisted field,
// so a field added to a slice never reaches storage without an edit here.
export function toSnapshot(state: PersistableState, now: number): PersistedSnapshotV1 {
  const { customer, delivery, cardSummary } = state.checkout;
  return {
    version: 1,
    step: state.checkout.step,
    productId: state.product.selectedProductId,
    quantity: state.product.quantity,
    customer: {
      fullName: customer.fullName,
      email: customer.email,
      phone: customer.phone,
      documentType: customer.documentType,
      documentNumber: customer.documentNumber,
    },
    delivery: {
      recipientName: delivery.recipientName,
      phone: delivery.phone,
      addressLine1: delivery.addressLine1,
      city: delivery.city,
      department: delivery.department,
      ...(delivery.addressLine2 === undefined ? {} : { addressLine2: delivery.addressLine2 }),
      ...(delivery.postalCode === undefined ? {} : { postalCode: delivery.postalCode }),
    },
    cardSummary: cardSummary ? { brand: cardSummary.brand, lastFour: cardSummary.lastFour } : null,
    transactionId: state.transaction.id,
    savedAt: now,
  };
}
