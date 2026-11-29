import { useAppDispatch } from '../../../app/hooks';
import { confirmSelection } from '../../checkout/checkout-slice';
import { formatCop } from '../../checkout/validators/money-format';
import { maxQuantity } from '../../checkout/validators/quantity-clamp';
import type { Product } from '../../../shared/api/types';
import { selectProduct, setQuantity } from '../product-slice';
import { PRODUCT_IMAGE_HEIGHT, PRODUCT_IMAGE_WIDTH } from '../product-image';
import styles from './ProductDetail.module.css';

export interface ProductDetailProps {
  readonly product: Product;
  readonly quantity: number;
  // True once the shopper has moved past step 1: the detail is shown read-only behind the card modal.
  readonly locked: boolean;
}

export function ProductDetail({ product, quantity, locked }: ProductDetailProps) {
  const dispatch = useAppDispatch();
  const upperLimit = maxQuantity(product.stock);
  return (
    <section className={styles.detail} aria-labelledby="product-detail-name">
      <button
        type="button"
        className={styles.back}
        disabled={locked}
        onClick={() => dispatch(selectProduct(null))}
      >
        Volver al catálogo
      </button>
      <figure className={styles.media}>
        <img
          className={styles.image}
          src={product.imageUrl}
          alt={product.name}
          width={PRODUCT_IMAGE_WIDTH}
          height={PRODUCT_IMAGE_HEIGHT}
          decoding="async"
        />
      </figure>
      <div className={styles.info}>
        <h2 id="product-detail-name" className={styles.name}>
          {product.name}
        </h2>
        <p className={styles.description}>{product.description}</p>
        <p className={styles.price}>{formatCop(product.priceInCents)}</p>
        <div className={styles.quantity} role="group" aria-label="Cantidad">
          <button
            type="button"
            className={styles.stepper}
            aria-label="Disminuir cantidad"
            disabled={locked || quantity <= 1}
            onClick={() => dispatch(setQuantity(quantity - 1))}
          >
            −
          </button>
          <output className={styles.quantityValue} aria-live="polite">
            {quantity}
          </output>
          <button
            type="button"
            className={styles.stepper}
            aria-label="Aumentar cantidad"
            disabled={locked || quantity >= upperLimit}
            onClick={() => dispatch(setQuantity(quantity + 1))}
          >
            +
          </button>
        </div>
        <button
          type="button"
          className={styles.primary}
          disabled={locked}
          onClick={() => dispatch(confirmSelection())}
        >
          Comprar
        </button>
      </div>
    </section>
  );
}
