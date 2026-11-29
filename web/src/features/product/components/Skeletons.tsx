import cardStyles from './ProductCard.module.css';
import listStyles from './ProductList.module.css';
import styles from './Skeletons.module.css';

const SKELETON_COUNT = 4;

// Shown while GET /products is pending. Each skeleton uses the card box and the image box of
// ProductCard, so the list does not move when the products arrive.
export function Skeletons() {
  return (
    <div role="status" aria-live="polite">
      <p className={styles.srOnly}>Cargando productos</p>
      <ul className={listStyles.list} aria-hidden="true">
        {Array.from({ length: SKELETON_COUNT }, (_, index) => (
          <li key={index} className={listStyles.item}>
            <div className={cardStyles.card}>
              <div className={cardStyles.media} />
              <div className={cardStyles.body}>
                <span className={`${styles.bar} ${styles.barWide}`} />
                <span className={`${styles.bar} ${styles.barShort}`} />
                <span className={`${styles.bar} ${styles.barShort}`} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
