/** Où commence chaque lettre dans la liste triée par nom : ce qu'il faut à la bande A–Z de l'application. */
export interface LetterStart { letter: string; start: number }

/** `rows` : une ligne par première lettre (accents déjà retirés), avec sa première position (0 = premier titre) et son nombre de titres. */
export function letterIndex(rows: { l: string | null; start: number; count: number }[]): { total: number; letters: LetterStart[] } {
  const starts = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    const letter = /^[A-Z]$/.test(r.l ?? '') ? (r.l as string) : '#';
    total += r.count;
    starts.set(letter, Math.min(starts.get(letter) ?? r.start, r.start));
  }
  return { total, letters: [...starts].map(([letter, start]) => ({ letter, start })).sort((a, b) => a.start - b.start) };
}
