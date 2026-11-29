import type { CardBrand } from '../../../shared/api/types';
import { brandLabel } from '../validators/card-mask';
import styles from './CardBrandLogo.module.css';

const LOGO_SRC: Readonly<Record<CardBrand, string>> = {
  VISA: '/icons/visa.svg',
  MASTERCARD: '/icons/mastercard.svg',
};

export interface CardBrandLogoProps {
  readonly brand: CardBrand;
}

// Shows the logo of the detected brand inside the card number field. The logo is a file from
// web/public, so the page needs no inline SVG or data: URI (Content-Security-Policy).
export function CardBrandLogo({ brand }: CardBrandLogoProps) {
  return (
    <img
      className={styles.logo}
      src={LOGO_SRC[brand]}
      alt={brandLabel(brand)}
      width={40}
      height={26}
    />
  );
}
