import type { Product } from '../../shared/api/types';

// Fake values only. The API base is a test origin, and the ids are not real ULIDs.
export const API_BASE = 'https://api.test/api/v1';

export function makeProduct(id: string, stock: number, priceInCents = 12_000_000): Product {
  return {
    id,
    sku: `sku-${id}`,
    name: `Producto de prueba ${id}`,
    description: `Descripción de prueba ${id}`,
    imageUrl: `/images/sku-001.webp`,
    priceInCents,
    currency: 'COP',
    stock,
  };
}

// Three products: one with stock 9 (quantity capped at 5), one with stock 3, one sold out.
export const CATALOG: readonly Product[] = [
  makeProduct('prd-a', 9),
  makeProduct('prd-b', 3, 8_950_000),
  makeProduct('prd-c', 0, 5_000_000),
];
