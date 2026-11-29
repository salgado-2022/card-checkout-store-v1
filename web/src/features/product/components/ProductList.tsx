import { useAppDispatch } from '../../../app/hooks';
import type { Product } from '../../../shared/api/types';
import { selectProduct } from '../product-slice';
import { ProductCard } from './ProductCard';
import styles from './ProductList.module.css';

export interface ProductListProps {
  readonly products: readonly Product[];
  readonly locked: boolean;
}

// Only the first card loads eagerly. It is the one that can sit in the first visible row on a phone.
export function ProductList({ products, locked }: ProductListProps) {
  const dispatch = useAppDispatch();
  if (products.length === 0) {
    return <p className={styles.empty}>No hay productos disponibles.</p>;
  }
  return (
    <ul className={styles.list}>
      {products.map((product, index) => (
        <li key={product.id} className={styles.item}>
          <ProductCard
            product={product}
            lazyImage={index > 0}
            locked={locked}
            onSelect={(productId) => dispatch(selectProduct(productId))}
          />
        </li>
      ))}
    </ul>
  );
}
