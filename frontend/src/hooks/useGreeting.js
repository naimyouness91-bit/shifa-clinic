import { useEffect, useState } from 'react';
import { getGreeting } from '../lib/greeting';

const REFRESH_MS = 60_000;

// Recalcule la salutation chaque minute tant que l'onglet est visible, et
// immédiatement au retour d'un onglet masqué / au focus de la fenêtre.
// L'état vit dans ce hook : seul le composant qui l'appelle est rerendu.
export function useGreeting() {
  const [greeting, setGreeting] = useState(getGreeting);

  useEffect(() => {
    let timer = null;

    const refresh = () => setGreeting(getGreeting());
    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      if (timer === null) timer = window.setInterval(refresh, REFRESH_MS);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', refresh);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return greeting;
}
