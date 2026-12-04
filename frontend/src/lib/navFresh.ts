/**
 * Les compteurs du menu (messages, forum, support...) étaient redemandés à CHAQUE changement de page. En naviguant vite, ce sont des requêtes pour rien :
 * on ne les redemande que s'ils ont plus de 20 s, sauf quand on entre ou sort de leur rubrique (le chiffre vient alors probablement de changer).
 * Le rafraîchissement régulier, lui, ne passe pas par ici.
 */
export const NAV_FRESH_MS = 20_000;
const seen = new Map<string, { at: number; path: string }>();

export function dueOnNav(key: string, session: string, path: string, section?: string, now = Date.now()): boolean {
  const id = `${key}|${session}`;
  const last = seen.get(id);
  const touchesSection = !!section && !!last && last.path !== path && (path.startsWith(section) || last.path.startsWith(section));
  if (last && now - last.at < NAV_FRESH_MS && !touchesSection) {
    last.path = path;
    return false;
  }
  seen.set(id, { at: now, path });
  return true;
}
