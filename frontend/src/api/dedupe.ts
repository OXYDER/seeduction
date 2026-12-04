import axios, { type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

/**
 * Ménage le serveur :
 *  - deux lectures identiques demandées en même temps ne font qu'une requête ;
 *  - quelques listes communes, qui changent rarement, sont gardées une minute ; la moindre modification faite depuis ce navigateur les redemande.
 */
export const KEPT_MS = 60_000;
const KEPT = ['/categories', '/roadmap/version', '/donations/donors', '/users/rank-colors', '/users/deleted-ids'];

const copy = <T,>(data: T): T => (data && typeof data === 'object' ? structuredClone(data) : data);

export function dedupe(next: AxiosAdapter, now: () => number = Date.now): AxiosAdapter {
  const running = new Map<string, Promise<AxiosResponse>>();
  const kept = new Map<string, { at: number; res: AxiosResponse }>();
  let version = 0; // change à chaque modification : une lecture partie avant ne doit pas être gardée

  return (config: InternalAxiosRequestConfig) => {
    const method = (config.method ?? 'get').toLowerCase();
    if (method !== 'get') {
      version++; kept.clear(); running.clear();
      return next(config);
    }
    // une lecture annulable, un fichier ou un suivi de progression restent indépendants
    if (config.signal || config.cancelToken || config.onDownloadProgress || (config.responseType && config.responseType !== 'json')) return next(config);

    const url = axios.getUri(config);
    const key = `${url}|${String(config.headers?.Authorization ?? '')}`;
    const share = (res: AxiosResponse) => ({ ...res, config, data: copy(res.data) });
    const path = (config.url ?? '').split('?')[0];
    const keep = KEPT.includes(path);
    const hit = keep ? kept.get(key) : undefined;
    if (hit && now() - hit.at < KEPT_MS) return Promise.resolve(share(hit.res));
    const pending = running.get(key);
    if (pending) return pending.then(share);

    const started = version;
    const run = next(config).then((res) => {
      if (keep && started === version) kept.set(key, { at: now(), res: { ...res, data: copy(res.data) } });
      return res;
    });
    running.set(key, run);
    const done = () => { if (running.get(key) === run) running.delete(key); };
    run.then(done, done);
    return run;
  };
}
