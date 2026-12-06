import { BadRequestException } from '@nestjs/common';
import { htmlToBbcode, looksLikeHtml } from './html-to-bbcode';
import { looksLikeBbcode, looksLikeMarkdown, markdownToBbcode } from './markdown-to-bbcode';

export type DescriptionFormat = 'bbcode' | 'html' | 'markdown' | 'text';

const ALIASES: Record<string, DescriptionFormat> = { bbcode: 'bbcode', bb: 'bbcode', html: 'html', markdown: 'markdown', md: 'markdown', text: 'text', txt: 'text', plain: 'text' };

/**
 * Une description envoyée par l'API, dans le format que l'envoyeur a sous la main, ramenée au BBCode du site.
 * `format` (descriptionFormat) force le choix : bbcode, html, markdown (md) ou text ; sans lui, le format est reconnu tout seul
 * (BBCode d'abord, puis HTML, puis Markdown ; sinon le texte reste tel quel).
 */
/** Longueur maximale d'une description : les détecteurs de format lisent tout le texte, un texte démesuré ne doit pas pouvoir occuper le serveur. */
export const MAX_DESCRIPTION = 60_000;
/** Le format est reconnu d'après le début du texte seulement. */
const SAMPLE = 20_000;

export function descriptionToBbcode(text: string | undefined | null, format?: string | null): string | undefined {
  if (text === undefined || text === null) return undefined;
  if (String(text).length > MAX_DESCRIPTION) throw new BadRequestException(`Description trop longue (${MAX_DESCRIPTION.toLocaleString('fr-CA')} caractères au plus)`);
  const wanted = ALIASES[String(format ?? '').trim().toLowerCase()];
  const kind: DescriptionFormat = wanted ?? ((s) => (looksLikeBbcode(s) ? 'bbcode' : looksLikeHtml(s) ? 'html' : looksLikeMarkdown(s) ? 'markdown' : 'text'))(String(text).slice(0, SAMPLE));
  if (kind === 'html') return htmlToBbcode(text);
  if (kind === 'markdown') return markdownToBbcode(text);
  return text;
}
