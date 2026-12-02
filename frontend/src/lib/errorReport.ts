/**
 * Envoie au serveur les erreurs JavaScript du navigateur (Admin > Erreurs > Site). Discret et sans danger : au plus 10 envois par visite, jamais d'exception,
 * jamais de données personnelles (message, pile d'appels et adresse de la page sans paramètres).
 */
let sent = 0;
const seen = new Set<string>();

function send(kind: string, message: string, stack?: string) {
  try {
    if (sent >= 10 || !message) return;
    const key = `${kind}|${message}`.slice(0, 200);
    if (seen.has(key)) return;
    seen.add(key); sent++;
    const body = JSON.stringify({ kind, message: message.slice(0, 500), stack: (stack ?? '').slice(0, 3000), url: location.pathname });
    void fetch('/api/errors/client', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
  } catch { /* ne jamais créer une erreur en rapportant une erreur */ }
}

export function watchErrors() {
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window) return; // ressource qui ne charge pas (image...) : pas une erreur de code
    // « ResizeObserver loop » et les erreurs d'extensions de navigateur : du bruit
    if (/ResizeObserver|Script error\.?$/.test(e.message ?? '')) return;
    send('erreur', e.message || 'Erreur JavaScript', e.error?.stack);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as any;
    if (r?.isAxiosError || r?.name === 'AbortError') return; // erreurs réseau déjà gérées par l'écran
    send('promesse rejetée', String(r?.message ?? r ?? 'Promesse rejetée'), r?.stack);
  });
}
