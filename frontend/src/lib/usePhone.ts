import { useEffect, useState } from 'react';

const QUERY = '(max-width: 760px)';

/** Vrai sur un écran de téléphone ; suit la rotation de l'appareil. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const m = window.matchMedia(QUERY);
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}
