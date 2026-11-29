import { useEffect, useRef, useState } from 'react';
import styles from './Countdown.module.css';

export const COUNTDOWN_SECONDS = 10;
const TICK_MS = 1000;

export interface CountdownProps {
  // Called once when the count reaches 0.
  readonly onElapsed: () => void;
}

// Visible countdown to the store. The text is always shown. The shrinking bar is decoration that
// the stylesheet hides under `prefers-reduced-motion`, which leaves plain text.
export function Countdown({ onElapsed }: CountdownProps) {
  const [remaining, setRemaining] = useState(COUNTDOWN_SECONDS);
  const onElapsedRef = useRef(onElapsed);
  useEffect(() => {
    onElapsedRef.current = onElapsed;
  }, [onElapsed]);
  useEffect(() => {
    if (remaining === 0) {
      onElapsedRef.current();
      return undefined;
    }
    const timer = setTimeout(() => setRemaining((value) => value - 1), TICK_MS);
    return () => clearTimeout(timer);
  }, [remaining]);
  return (
    <div className={styles.countdown}>
      <p className={styles.text} aria-live="polite">
        {`Volverás a la tienda en ${remaining} ${remaining === 1 ? 'segundo' : 'segundos'}`}
      </p>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} />
      </div>
    </div>
  );
}
