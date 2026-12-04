import axios from 'axios';
import { useAuthStore } from '../store/auth';
import { useLockdownStore } from '../store/lockdown';
import { trackStart, trackEnd } from '../store/loading';
import { dedupe } from './dedupe';
import { clearSnapshots } from '../lib/snapshot';

export const api = axios.create({ baseURL: '/api' });
api.defaults.adapter = dedupe(axios.getAdapter(axios.defaults.adapter));

api.interceptors.request.use((config) => {
  trackStart(config); // écran de chargement global (voir GlobalLoader)
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => {
    trackEnd(res.config);
    // ce qu'on a le droit de voir a changé (contenu adulte, profils famille) : ce qui avait été gardé pour l'affichage immédiat n'est peut-être plus à montrer
    if (res.config.method !== 'get' && /^\/(users\/me\/adult|adult|family)/.test(res.config.url ?? '')) clearSnapshots();
    return res;
  },
  (err) => {
    trackEnd(err?.config);
    // Alerte générale : le serveur refuse tout (503 « lockdown ») ; l'application passe sur l'écran de déblocage.
    if (err.response?.status === 503 && err.response?.data?.lockdown) useLockdownStore.getState().setLocked(true);
    else if (err.response?.status === 401) useAuthStore.getState().logout();
    return Promise.reject(err);
  },
);
