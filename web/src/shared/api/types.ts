// Response and request shapes of the payment API (`/api/v1`). Field names and literal unions match
// `.kiro/steering/api-contract.md` and the DTOs in `api/src/infrastructure/http/dto`. The web app
// keeps its own copies because `web/` and `api/` are separate TypeScript projects.

export type CardBrand = 'VISA' | 'MASTERCARD';

export type DocumentType = 'CC' | 'CE' | 'NIT' | 'PP';

export type TransactionStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';

export interface Product {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  readonly imageUrl: string;
  readonly priceInCents: number;
  readonly currency: string;
  readonly stock: number;
}

export interface Fees {
  readonly currency: string;
  readonly baseFeeInCents: number;
  readonly deliveryFeeInCents: number;
}

export interface AcceptanceLink {
  readonly token: string;
  readonly permalink: string;
}

export interface AcceptanceTokensResponse {
  readonly acceptanceToken: AcceptanceLink;
  readonly acceptPersonalAuth: AcceptanceLink;
}

export interface CustomerDraft {
  readonly fullName: string;
  readonly email: string;
  readonly phone: string;
  readonly documentType: DocumentType;
  readonly documentNumber: string;
}

export interface CustomerResponse extends CustomerDraft {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DeliveryDraft {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine1: string;
  readonly addressLine2?: string;
  readonly city: string;
  readonly department: string;
  readonly postalCode?: string;
}

export interface PaymentBody {
  readonly cardToken: string;
  readonly installments: number;
  readonly brand: CardBrand;
  readonly lastFour: string;
}

// Body of POST /transactions. It never carries an amount: the API computes every amount.
export interface CreateTransactionBody {
  readonly productId: string;
  readonly quantity: number;
  readonly customerId: string;
  readonly delivery: DeliveryDraft;
  readonly payment: PaymentBody;
  readonly acceptanceToken: string;
  readonly acceptPersonalAuth: string;
}

export interface TransactionAmounts {
  readonly currency: string;
  readonly subtotalInCents: number;
  readonly baseFeeInCents: number;
  readonly deliveryFeeInCents: number;
  readonly totalInCents: number;
}

export interface TransactionCard {
  readonly brand: CardBrand;
  readonly lastFour: string;
}

// Response of POST /transactions (201, and 200 on an idempotent replay). Never includes the token.
export interface TransactionResponse {
  readonly id: string;
  readonly reference: string;
  readonly status: TransactionStatus;
  readonly amounts: TransactionAmounts;
  readonly deliveryId: string;
  readonly card: TransactionCard;
  readonly createdAt: string;
}

// Response of GET /transactions/:id. `statusReason` appears only on a final status that carries one.
export interface TransactionDetailResponse {
  readonly id: string;
  readonly reference: string;
  readonly status: TransactionStatus;
  readonly statusReason?: string;
  readonly amounts: TransactionAmounts;
  readonly deliveryId: string;
  readonly card: TransactionCard;
  readonly productId: string;
  readonly quantity: number;
  readonly installments: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly finalizedAt?: string;
}
