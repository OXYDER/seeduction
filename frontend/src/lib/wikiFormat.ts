import { bbcodeToHtml } from './bbcode';
import { BREAK, HEAD_CLOSE, HEAD_OPEN, reflow } from './sentences';

/** Le texte d'un article d'aide, aéré : intertitres, courts paragraphes, puces lisibles. */
export function wikiBodyHtml(bbcode: string): string {
  return bbcodeToHtml(reflow(bbcode))
    .replace(new RegExp(`(?:<br />)*${HEAD_OPEN}<strong>([\\s\\S]*?)</strong>:?${HEAD_CLOSE}(?:<br />)*`, 'g'), '<h4>$1</h4>')
    .split(BREAK).join('<span class="wiki-br"></span>');
}
