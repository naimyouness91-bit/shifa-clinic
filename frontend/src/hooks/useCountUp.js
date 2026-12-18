import { useEffect, useRef, useState } from 'react';

// Animates a numeric value from 0 to `value` over 600ms (ease-out cubic).
// Respects prefers-reduced-motion by jumping straight to the final value.
export function useCountUp(value, duration = 600) {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const [display, setDisplay] = useState(numeric ?? 0);
  const rafRef = useRef(null);

  useEffect(() => {
    if (numeric === null) return undefined;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(numeric);
      return undefined;
    }

    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(numeric * eased);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [numeric, duration]);

  return numeric === null ? value : display;
}
