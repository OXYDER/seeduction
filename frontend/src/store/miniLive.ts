import { create } from 'zustand';

/**
 * Mini-lecteur du direct qui suit la navigation (coin bas droit du site).
 * - `play` : le direct continue en petit pendant qu'on navigue ;
 * - `ask`  : on a quitté la page du direct sans répondre (bouton Précédent, par exemple) : le coin propose de continuer ;
 * - `off`  : rien.
 */
interface MiniLive {
  mode: 'off' | 'ask' | 'play';
  url: string;
  title: string;
  play: (url: string, title: string) => void;
  offer: (url: string, title: string) => void;
  close: () => void;
}

export const useMiniLive = create<MiniLive>((set) => ({
  mode: 'off',
  url: '',
  title: '',
  play: (url, title) => set({ mode: 'play', url, title }),
  offer: (url, title) => set({ mode: 'ask', url, title }),
  close: () => set({ mode: 'off' }),
}));
