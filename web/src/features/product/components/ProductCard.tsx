import { formatCop } from '../../checkout/validators/money-format';
import type { Product } from '../../../shared/api/types';
import { PRODUCT_IMAGE_HEIGHT, PRODUCT_IMAGE_WIDTH } from '../product-image';
import styles from './ProductCard.module.css';

export interface ProductCardProps {
  readonly product: Product;
  // Cards after the first row load their image lazily.
  readonly lazyImage: boolean;
  // False while the checkout is past step 1: the card stays visible but cannot be chosen.
  readonly locked: boolean;
  readonly onSelect: (productId: string) => void;
}

// A product with no stock is shown as "Agotado" over its image and its button is disabled, so it
// cannot be selected. The price sits in the footer, pinned to the bottom edge of every card.
export function ProductCard({ product, lazyImage, locked, onSelect }: ProductCardProps) {
  const soldOut = product.stock === 0;
  return (
    <button
      type="button"
      className={`${styles.card} ${styles.interactive}`}
      disabled={soldOut || locked}
      onClick={() => onSelect(product.id)}
    >
      <span className={styles.media}>
        <img
          className={soldOut ? `${styles.image} ${styles.imageSoldOut}` : styles.image}
          src={product.imageUrl}
          alt={product.name}
          width={PRODUCT_IMAGE_WIDTH}
          height={PRODUCT_IMAGE_HEIGHT}
          loading={lazyImage ? 'lazy' : 'eager'}
          decoding="async"
        />
        {soldOut ? <span className={styles.badge}>Agotado</span> : null}
      </span>
      <span className={styles.body}>
        <span className={styles.name}>{product.name}</span>
        <span className={styles.footer}>
          <span className={styles.price}>{formatCop(product.priceInCents)}</span>
          {soldOut ? null : <span className={styles.meta}>Disponibles: {product.stock}</span>}
        </span>
      </span>
    </button>
  );
}
