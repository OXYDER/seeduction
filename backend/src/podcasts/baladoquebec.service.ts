import { Injectable, Logger } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { assertPublicHost } from '../importer/net-guard';
import { safeUrl } from '../radio/radio-clean';
import { decodeEntities } from './podcast-clean';
import type { Show } from './podcast-clean';
const BASE = 'https://baladoquebec.ca';
const CURSOR = 'podcastBaladoQuebecCursor';
const BATCH_SIZE = 20;
type Cursor = { page: number; urls: string[]; offset: number };

/** BaladoQuébec : lecture graduelle du répertoire, avec reprise de la pagination. */
@Injectable()
export class BaladoQuebecService {
  private readonly log = new Logger('BaladoQuébec');
  constructor(private settings: SettingsService) {}
  private async getPage(url: string): Promise<string> {
    let current = url;
    for (let hop = 0; hop <= 4; hop++) {
      const parsed = new URL(current);
      if (!['baladoquebec.ca', 'www.baladoquebec.ca'].includes(parsed.hostname)) throw new Error('Redirection BaladoQuébec refusée.');
      await assertPublicHost(parsed.hostname);
      const response = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Seeduction-Podcast-Directory/1.0', Accept: 'text/html,application/xhtml+xml' } });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) { current = new URL(location, current).toString(); continue; }
      if (!response.ok) throw new Error(`BaladoQuébec répond ${response.status}.`);
      const html = await response.text();
      if (Buffer.byteLength(html, 'utf8') > 8 * 1024 * 1024) throw new Error('Page BaladoQuébec trop volumineuse.');
      return html;
    }
    throw new Error('Trop de redirections BaladoQuébec.');
  }
  private directoryLinks(html: string): string[] {
    const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ?? html;
    const found = new Set<string>();
    const anchors = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const ignored = /^(podcast|connexion|inscription|contact|a-propos|about|mentions-legales|politique-de-confidentialite|categories|producteurs|recherche|login|register)$/i;
    for (const m of main.matchAll(anchors)) {
      let url: URL;
      try { url = new URL(decodeEntities(m[1]).trim(), BASE); } catch { continue; }
      if (!['baladoquebec.ca', 'www.baladoquebec.ca'].includes(url.hostname)) continue;
      const slug = url.pathname.replace(/^\/+|\/+$/g, '');
      if (!slug || slug.includes('/') || ignored.test(slug) || !/^[a-z0-9][a-z0-9-]{2,}$/i.test(slug) || /^page-?\d+$/i.test(slug)) continue;
      found.add(`${BASE}/${slug}`);
    }
    return [...found];
  }
  private feedLink(html: string): string | null {
    const anchors = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    for (const m of html.matchAll(anchors)) {
      const label = decodeEntities(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!/feed\s*rss|rss\s*feed|flux\s*rss/i.test(label)) continue;
      const href = /href\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1];
      if (href) { const safe = safeUrl(new URL(decodeEntities(href), BASE).toString()); if (safe) return safe; }
    }
    const alt = /<link\b(?=[^>]*rel=["']alternate["'])(?=[^>]*type=["']application\/(?:rss\+xml|atom\+xml)["'])[^>]*href=["']([^"']+)["'][^>]*>/i.exec(html)?.[1];
    return alt ? safeUrl(new URL(decodeEntities(alt), BASE).toString()) : null;
  }
  async discoverBatch(): Promise<{ shows: Show[]; scanned: number; remaining: boolean }> {
    const saved = await this.settings.get<Cursor>(CURSOR);
    const cursor: Cursor = saved && Number.isInteger(saved.page) && Array.isArray(saved.urls)
      ? { page: Math.max(1, saved.page), urls: saved.urls, offset: Math.max(0, saved.offset || 0) }
      : { page: 1, urls: [], offset: 0 };
    const shows: Show[] = []; let scanned = 0; let pagesFetched = 0;
    while (scanned < BATCH_SIZE) {
      if (cursor.offset >= cursor.urls.length) {
        if (pagesFetched >= 2) break;
        this.log.log(`Lecture de BaladoQuébec, page ${cursor.page}`);
        const html = await this.getPage(`${BASE}/podcast?page=${cursor.page}`);
        const links = this.directoryLinks(html);
        if (!links.length) { cursor.urls = []; cursor.offset = 0; break; }
        cursor.urls = links; cursor.offset = 0; cursor.page++; pagesFetched++;
      }
      const detail = cursor.urls[cursor.offset++]; scanned++;
      if (scanned > 1) await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        const html = await this.getPage(detail);
        const feedUrl = this.feedLink(html);
        if (!feedUrl) continue;
        const rawTitle = /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
        const title = decodeEntities(rawTitle).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/\s*[|–-]\s*BaladoQuébec.*$/i, '').trim().slice(0, 200);
        if (title) shows.push({ piId: null, itunesId: null, feedUrl, title, author: null, description: null, image: null, link: detail, language: 'fr-ca', categories: [], explicit: false });
      } catch (e: any) { this.log.warn(`Fiche ignorée : ${String(e?.message ?? e).slice(0, 140)}`); }
    }
    const remaining = cursor.offset < cursor.urls.length || pagesFetched >= 2;
    await this.settings.set(CURSOR, remaining ? cursor : { page: cursor.page, urls: [], offset: 0 });
    return { shows, scanned, remaining };
  }
}
