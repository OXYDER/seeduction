/**
 * La recherche de balados d'Apple (sans clé) : deuxième source de découverte, à côté de Podcast Index. Elle ne sert qu'à trouver l'adresse des flux ;
 * les épisodes viennent toujours du flux de l'éditeur.
 */
export async function searchApple(term: string): Promise<any[]> {
  const query = new URLSearchParams({ media: 'podcast', entity: 'podcast', country: 'CA', limit: '200', term }).toString();
  let r: Response;
  try {
    r = await fetch(`https://itunes.apple.com/search?${query}`, { headers: { 'User-Agent': 'podcast-directory-sync/1.0' }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error('Apple ne répond pas.');
  }
  if (!r.ok) throw new Error(`Apple a répondu ${r.status}.`);
  const body: any = await r.json();
  return Array.isArray(body?.results) ? body.results : [];
}
