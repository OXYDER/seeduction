import { BadRequestException, Injectable } from '@nestjs/common';
import * as dns from 'dns';
import * as http from 'http';
import * as https from 'https';
import * as net from 'net';

export interface LinkPreview { url: string; title: string | null; description: string | null; siteName: string | null }

const MAX_BYTES = 400_000;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;
const TTL_MS = 6 * 3_600_000;
const NEGATIVE_TTL_MS = 10 * 60_000;

/** Une adresse IPv6 écrite sous n'importe quelle forme (abrégée, avec une partie IPv4 en décimal) en 8 groupes de 16 bits ; `null` si elle est illisible. */
export function expandV6(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0];
  const dotted = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (dotted) {
    const o = dotted.slice(1).map(Number);
    if (o.some((x) => x > 255)) return null;
    s = s.slice(0, dotted.index) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parse = (x: string) => (x === '' ? [] : x.split(':'));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const all = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail];
  const nums = all.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN));
  return nums.length === 8 && nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

/** Adresse IPv4 / IPv6 publique ? (jamais une adresse privée, locale, de bouclage ou réservée : on ne laisse pas le serveur être utilisé pour atteindre le réseau interne). */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && ip.split('.')[2] === '0'))) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const g = expandV6(ip);
    if (!g) return false;
    const v4 = (hi: number, lo: number) => isPublicIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    const first5Zero = g.slice(0, 5).every((x) => x === 0);
    if (first5Zero && g[5] === 0 && g[6] === 0 && g[7] <= 1) return false; // :: et ::1
    if (first5Zero && (g[5] === 0xffff || g[5] === 0)) return v4(g[6], g[7]); // ::ffff:a.b.c.d (écrite en décimal ou en hexadécimal) et ::a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4(g[6], g[7]); // NAT64
    if (g[0] === 0x2002) return v4(g[1], g[2]); // 6to4
    if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) return false; // Teredo, documentation
    if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00) return false; // locale unique, lien local, site local, multidiffusion
    return true;
  }
  return false;
}

/** Entités HTML nommées les plus courantes dans les titres français. */
const NAMED: Record<string, string> = {
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', auml: 'ä', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü', yuml: 'ÿ',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Agrave: 'À', Acirc: 'Â', Ccedil: 'Ç', Icirc: 'Î', Ocirc: 'Ô', Ugrave: 'Ù', oelig: 'œ', OElig: 'Œ',
  hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', times: '×', deg: '°',
};
const decode = (s: string) => s
  .replace(/&([A-Za-z]+);/g, (m, n) => NAMED[n] ?? m)
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_m, n) => { const c = Number(n); return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : ''; })
  .replace(/\s+/g, ' ').trim();

const HEAD_BYTES = 64_000;
const MAX_TAG = 1500;
const MAX_METAS = 80;

/** Les balises <meta> de la page, lues une à une (un morceau de 1 500 caractères au plus par balise) : nom ou propriété -> contenu. */
function metaTags(head: string): { key: string; content: string }[] {
  const out: { key: string; content: string }[] = [];
  const lower = head.toLowerCase();
  let pos = 0;
  for (let tries = 0; out.length < MAX_METAS && tries < 600; tries++) {
    const at = lower.indexOf('<meta', pos);
    if (at < 0) break;
    pos = at + 5;
    const end = head.indexOf('>', at);
    if (end < 0 || end - at > MAX_TAG) continue;
    const attrs = new Map<string, string>();
    const re = /([a-zA-Z:_-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (let m = re.exec(head.slice(at, end)); m; m = re.exec(head.slice(at, end))) attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? '');
    const key = (attrs.get('property') ?? attrs.get('name') ?? '').toLowerCase();
    const content = attrs.get('content');
    if (key && content !== undefined) out.push({ key, content });
  }
  return out;
}

function metaContent(tags: { key: string; content: string }[], keys: string[]): string | null {
  for (const key of keys) {
    for (const tag of tags) if (tag.key === key && decode(tag.content)) return decode(tag.content);
  }
  return null;
}

function titleOf(head: string): string | null {
  const lower = head.toLowerCase();
  const at = lower.indexOf('<title');
  if (at < 0) return null;
  const open = head.indexOf('>', at);
  if (open < 0 || open - at > 200) return null;
  const close = lower.indexOf('</title', open);
  if (close < 0 || close - open > 2000) return null;
  return decode(head.slice(open + 1, close)) || null;
}

/** Titre, description et nom du site d'une page web, lus dans sa balise <title> et ses balises Open Graph. */
export function parsePreview(html: string, url: string): LinkPreview {
  const head = html.slice(0, HEAD_BYTES);
  const tags = metaTags(head);
  const title = metaContent(tags, ['og:title', 'twitter:title']) ?? titleOf(head);
  const description = metaContent(tags, ['og:description', 'twitter:description', 'description']);
  const siteName = metaContent(tags, ['og:site_name']);
  return { url, title: title ? title.slice(0, 140) : null, description: description ? description.slice(0, 240) : null, siteName: siteName ? siteName.slice(0, 60) : null };
}

/**
 * Aperçu d'un lien collé dans le chat (titre, description, nom du site ; jamais d'image, pour ne pas faire charger de contenu externe aux lecteurs).
 * Le serveur va chercher la page lui-même, avec des garde-fous : http(s) seulement, ports 80 et 443, adresse résolue vérifiée publique ET utilisée telle quelle pour
 * la connexion (pas de redirection vers le réseau interne, pas de « DNS rebinding »), 5 s, 400 Ko, pages HTML seulement, 3 redirections au plus.
 */
@Injectable()
export class LinkPreviewService {
  private cache = new Map<string, { at: number; value: LinkPreview | null }>();
  private hits = new Map<string, number[]>();

  /** 30 aperçus par minute et par membre. */
  private allow(userId: string) {
    const now = Date.now();
    const list = (this.hits.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (list.length >= 30) return false;
    list.push(now);
    this.hits.set(userId, list);
    return true;
  }

  async preview(userId: string, raw: string, ownHost?: string): Promise<LinkPreview | null> {
    let url: URL;
    try { url = new URL(String(raw ?? '').slice(0, 800)); } catch { throw new BadRequestException('Adresse invalide'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BadRequestException('Adresse invalide');
    if (ownHost && url.host === ownHost) return null; // les liens du site ont déjà leur propre affichage
    url.hash = '';
    const key = url.toString();
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < (hit.value ? TTL_MS : NEGATIVE_TTL_MS)) return hit.value;
    if (!this.allow(userId)) throw new BadRequestException('Trop d\'aperçus demandés : patiente un instant');
    let value: LinkPreview | null = null;
    try {
      const html = await this.fetchHtml(url, 0);
      value = html ? parsePreview(html, key) : null;
      if (value && !value.title && !value.description) value = null;
    } catch { value = null; }
    if (this.cache.size >= 500) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private async fetchHtml(url: URL, depth: number): Promise<string | null> {
    // LINK_PREVIEW_ALLOW_PRIVATE=1 : réservé aux tests automatiques (serveur local) ; jamais en production.
    const testing = process.env.LINK_PREVIEW_ALLOW_PRIVATE === '1';
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    if (!testing && port !== 80 && port !== 443) return null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await dns.promises.lookup(host, { all: true });
    if (addrs.length === 0 || (!testing && !addrs.every((a) => isPublicIp(a.address)))) return null;
    const chosen = addrs[0];
    const lib = url.protocol === 'https:' ? https : http;

    return new Promise<string | null>((resolve) => {
      const req = lib.request(
        {
          host, port, path: `${url.pathname}${url.search}`, method: 'GET', timeout: TIMEOUT_MS, servername: host,
          headers: { 'User-Agent': 'SeeductionLinkPreview/1.0 (+aperçu de lien)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'fr,en;q=0.7', Host: url.host },
          // La connexion se fait vers l'adresse déjà vérifiée : elle ne peut pas changer entre la vérification et la connexion.
          lookup: ((_h: string, opts: any, cb: any) => (opts?.all ? cb(null, [{ address: chosen.address, family: chosen.family }]) : cb(null, chosen.address, chosen.family))) as any,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (depth >= MAX_REDIRECTS) return resolve(null);
            let next: URL;
            try { next = new URL(res.headers.location, url); } catch { return resolve(null); }
            if (next.protocol !== 'http:' && next.protocol !== 'https:') return resolve(null);
            this.fetchHtml(next, depth + 1).then(resolve).catch(() => resolve(null));
            return;
          }
          const type = String(res.headers['content-type'] ?? '');
          if (status < 200 || status >= 300 || !/text\/html|application\/xhtml/i.test(type)) { res.resume(); return resolve(null); }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            size += c.length;
            chunks.push(c);
            if (size >= MAX_BYTES) { res.destroy(); resolve(Buffer.concat(chunks).toString('utf8')); }
          });
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          res.on('error', () => resolve(chunks.length ? Buffer.concat(chunks).toString('utf8') : null));
        },
      );
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.on('error', () => resolve(null));
      req.end();
    });
  }
}
