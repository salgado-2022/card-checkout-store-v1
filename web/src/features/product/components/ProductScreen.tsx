import { useEffect, type ReactNode } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/hooks';
import { describeApiError } from '../../../shared/api/error-messages';
import { fetchProducts } from '../product-thunks';
import { ProductDetail } from './ProductDetail';
import { ProductList } from './ProductList';
import { Skeletons } from './Skeletons';
import styles from './ProductScreen.module.css';

// Screen 1: catalog and detail. It is shown for steps 1 and 2. It requests GET /products each time it
// mounts, so returning from a later step shows fresh stock.
export function ProductScreen() {
  const dispatch = useAppDispatch();
  const step = useAppSelector((state) => state.checkout.step);
  const status = useAppSelector((state) => state.product.status);
  const error = useAppSelector((state) => state.product.error);
  const items = useAppSelector((state) => state.product.items);
  const quantity = useAppSelector((state) => state.product.quantity);
  const selectedId = useAppSelector((state) => state.product.selectedProductId);
  const locked = step !== 1;

  useEffect(() => {
    void dispatch(fetchProducts());
  }, [dispatch]);

  return (
    <section className={styles.screen}>
      <h1 className={styles.title}>Tienda de productos</h1>
      {renderBody()}
    </section>
  );

  function renderBody(): ReactNode {
    if (status === 'error' && error !== null) {
      return (
        <div className={styles.error} role="alert">
          <p className={styles.errorText}>{describeApiError(error)}</p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => void dispatch(fetchProducts())}
          >
            Reintentar
          </button>
        </div>
      );
    }
    if (status !== 'ready') {
      return <Skeletons />;
    }
    const selected = items.find((item) => item.id === selectedId);
    if (selected) {
      return <ProductDetail product={selected} quantity={quantity} locked={locked} />;
    }
    return <ProductList products={items} locked={locked} />;
  }
}
