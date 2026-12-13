/**
 * Aère un texte d'aide écrit d'un seul bloc (BBCode), sans en changer un mot : les longues lignes deviennent de courts paragraphes,
 * coupés entre deux phrases ; les longues puces passent à la ligne. Aucune importation ici : le serveur teste ce fichier.
 */

/** Saut de ligne à l'intérieur d'une puce (une puce doit tenir sur une seule ligne BBCode). */
export const BREAK = '\uE000';
/** Encadrent une ligne qui est un intertitre. */
export const HEAD_OPEN = '\uE001';
export const HEAD_CLOSE = '\uE002';

const TAG = /^\[(\/?)(?:b|i|u|s|url|color|size)(?:=[^\]]*)?\]/i;

export const plainLength = (bbcode: string) => bbcode.replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, '').length;

/** Les phrases d'une ligne : jamais coupée à l'intérieur d'une balise, d'une parenthèse ou de guillemets. */
export function splitSentences(line: string): string[] {
  const out: string[] = [];
  let tags = 0;
  let round = 0;
  let quote = 0;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const tag = c === '[' ? TAG.exec(line.slice(i)) : null;
    if (tag) { tags = Math.max(0, tags + (tag[1] ? -1 : 1)); i += tag[0].length - 1; continue; }
    if (c === '(') round++;
    else if (c === ')') round = Math.max(0, round - 1);
    else if (c === '«') quote++;
    else if (c === '»') quote = Math.max(0, quote - 1);
    if (!'.!?…'.includes(c)) continue;
    // « 1. Lire la fiche » n'est pas une fin de phrase.
    if (c === '.' && /(^|[^\d])\d{1,2}$/.test(line.slice(0, i))) continue;
    let end = i + 1;
    let left = tags;
    for (let close = TAG.exec(line.slice(end)); close && close[1]; close = TAG.exec(line.slice(end))) { end += close[0].length; left--; }
    if (left > 0 || round || quote) continue;
    const next = /^[ \t]+(?=[A-ZÀ-ÖØ-Þ«[]|\p{Extended_Pictographic})/u.exec(line.slice(end));
    if (!next) continue;
    out.push(line.slice(start, end));
    start = end + next[0].length;
    i = start - 1;
    tags = 0;
  }
  if (start < line.length) out.push(line.slice(start));
  return out;
}

/** Regroupe les phrases en paragraphes courts ; pas de petite phrase orpheline à la fin. */
export function groupSentences(sentences: string[], max = 220): string[] {
  const groups: string[] = [];
  for (const s of sentences) {
    const last = groups[groups.length - 1];
    if (last && plainLength(last) + plainLength(s) <= max) groups[groups.length - 1] = `${last} ${s}`;
    else groups.push(s);
  }
  if (groups.length > 1 && plainLength(groups[groups.length - 1]) < 60) {
    const tail = groups.pop()!;
    groups[groups.length - 1] += ` ${tail}`;
  }
  return groups;
}

export function reflow(body: string): string {
  let inBlock = 0; // [code], [quote], [spoiler] : laissés tels quels
  return body.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const opened = (line.match(/\[(code|quote|spoiler)(=[^\]]*)?\]/gi) ?? []).length;
    const closed = (line.match(/\[\/(code|quote|spoiler)\]/gi) ?? []).length;
    const keep = inBlock > 0 || opened > 0;
    inBlock = Math.max(0, inBlock + opened - closed);
    if (keep) return line;
    if (/^\[b\][^[\]]{2,90}\[\/b\]:?[ \t]*$/.test(line)) return `${HEAD_OPEN}${line.trim()}${HEAD_CLOSE}`;
    const bullet = line.startsWith('• ');
    // « • Chat et réactions : … » : l'étiquette en gras se repère d'un coup d'œil.
    const text = bullet ? line.slice(2).replace(/^([^[\]:.!?(«]{3,42}?) : /, '[b]$1[/b] : ') : line;
    const mark = bullet ? '• ' : '';
    if (plainLength(text) <= 260) return mark + text;
    return mark + groupSentences(splitSentences(text)).join(bullet ? BREAK : '\n\n');
  }).join('\n');
}
