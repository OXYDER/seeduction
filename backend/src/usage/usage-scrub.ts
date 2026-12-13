/**
 * Ce qu'un membre a tapé, débarrassé de ce qui pourrait désigner quelqu'un ou ouvrir un compte (adresse courriel, mention,
 * adresse IP, passkey, clé, lien, long numéro) avant d'être compté. `null` s'il ne reste rien à compter.
 */
export function scrubTerm(raw: unknown, max = 100): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw
    .slice(0, 500)
    .toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/g, ' ')
    .replace(/@[\p{L}\p{N}_.-]+/gu, ' ')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, ' ')
    .replace(/(?:[0-9a-f]{1,4}:){3,}[0-9a-f:]*/g, ' ')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, ' ')
    .replace(/\b(?=[a-z_]*\d)[a-z0-9_]{16,}\b/g, ' ')
    .replace(/\b\d{6,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length < 2 ? null : s.slice(0, max);
}
