import cardStyles from './ProductCard.module.css';
import listStyles from './ProductList.module.css';
import styles from './Skeletons.module.css';

const SKELETON_COUNT = 4;

// Shown while GET /products is pending. Each skeleton uses the card, image and body boxes of
// ProductCard, and bars of the same height as the name, price and meta lines, so the list does not
// move when the products arrive.
export function Skeletons() {
  return (
    <div role="status" aria-live="polite">
      <p className={styles.srOnly}>Cargando productos</p>
      <ul className={listStyles.list} aria-hidden="true">
        {Array.from({ length: SKELETON_COUNT }, (_, index) => (
          <li key={index} className={listStyles.item}>
            <div className={cardStyles.card}>
              <div className={cardStyles.media}>
                <div className={styles.image} />
              </div>
              <div className={cardStyles.body}>
                <span className={`${styles.bar} ${styles.name}`} />
                <div className={cardStyles.footer}>
                  <span className={`${styles.bar} ${styles.price}`} />
                  <span className={`${styles.bar} ${styles.meta}`} />
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
