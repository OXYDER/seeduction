import { useEffect } from 'react';

/** Demande aux moteurs de recherche et aux robots d'ignorer la page affichée. */
export function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow, noarchive, nosnippet';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}
