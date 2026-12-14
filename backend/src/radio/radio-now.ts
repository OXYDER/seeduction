/**
 * Ce qui joue en ce moment : où chaque diffuseur le publie, et comment lire sa réponse. Tout est pur (aucun réseau ici).
 * Seules des adresses connues et écrites ici sont interrogées : jamais l'adresse libre d'une fiche de station.
 * Les autres stations envoient parfois le titre dans leur flux ; c'est alors l'application, déjà branchée dessus, qui le lit.
 */
export interface Song { title: string; artist: string; at: number | null }
export interface NowPlaying { song: Song | null; show: string | null; recent: Song[] }
export type NowParser = 'triton' | 'simard' | 'winmedia' | 'torres' | 'leclerc' | 'qub' | 'rnc' | 'arsenal';
export interface NowSource { url: string; parser: NowParser; ttl: number }

const SONGS_TTL = 20_000;
const SHOW_TTL = 10 * 60_000;
const HISTORY = 6 * 3600_000; // plus vieux : un site qui ne se met plus à jour, on n'en montre rien
const RECENT = 10;

// ------------------------------------------------------------------ les sources, par indicatif

/** Groupe Simard : la page « jouées récemment » de chaque station. */
const SIMARD: Record<string, string> = {
  CHJM: 'www.mix997.com', CKRB: 'www.coolfm.biz', CIEL: 'www.ciel103.com', CIBM: 'www.cibm107.com',
  CHOX: 'www.chox97.com', CHLC: 'www.chlc.com', CFYX: 'www.cfyxrimouski.com',
};

/** Arsenal Média : le site de chaque station donne la grille du jour (le nom de l'émission). */
const ARSENAL: Record<string, string> = {
  CFEI: 'o1065.ca', CFZZ: 'o1041.ca', CJLM: 'o1035.ca', CFLM: 'o971.ca', CJDM: 'o921.ca', CFJO: 'o973.ca', CHEQ: 'o1015.ca', CIKI: 'o987.ca',
  CFVD: 'o955.ca', CHOE: 'o953.ca', CHGO: 'oabitibi.ca', CIPC: 'o991.ca',
  CHRD: 'vivadrummondville.com', CFDA: 'viva1019.com', CKLD: 'viva1055.com', CJOI: 'viva1029.com', CFVM: 'viva999.ca', CHRM: 'viva1053.com', CHOA: 'viva965.com', CKCN: 'viva941.com',
  CJSQ: 'hitcountry927.com', CJIT: 'hitcountry1067.com', CKYQ: 'hitcountry957.com', CHCT: 'hitcountry1053.com', CKGS: 'hitcountry1055.com',
};

const OTHERS: Record<string, NowSource> = {
  CFNJ: { url: 'https://cfnj.net/WinMedia/archive_titres.json', parser: 'winmedia', ttl: SONGS_TTL },
  CKOD: { url: 'https://torres-media.streamb.online/CKOD-3517626015/nowplaying', parser: 'torres', ttl: SONGS_TTL },
  CJPX: { url: 'https://995.fm/json', parser: 'qub', ttl: 60_000 },
  CJEC: { url: 'https://wknd.fm/json', parser: 'leclerc', ttl: 60_000 },
  CFEL: { url: 'https://www.blvd.fm/json', parser: 'leclerc', ttl: 60_000 },
  CHOI: { url: 'https://api.radiox.com/currently-onair', parser: 'rnc', ttl: 60_000 },
};

/** Le nom du flux chez Triton (StreamTheWorld), tiré de son adresse ; `null` pour les autres diffuseurs. */
export function tritonMount(streamUrl: string): string | null {
  let u: URL;
  try { u = new URL(streamUrl); } catch { return null; }
  if (!/(^|\.)streamtheworld\.com$/i.test(u.hostname)) return null;
  const part = u.pathname.split('/').filter((p) => p && p !== 'api' && p !== 'livestream-redirect')[0] ?? '';
  const mount = part.replace(/\.(aac|mp3|m3u8?|pls)$/i, '').replace(/_SC$/i, '');
  return /^[A-Za-z0-9_]{3,30}$/.test(mount) ? mount.toUpperCase() : null;
}

/** La date du jour au Québec, comme les sites Arsenal la demandent (MM/JJ/AAAA). */
const quebecDay = (now: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export function nowSources(station: { url: string; callSign: string | null }, now = Date.now()): NowSource[] {
  const out: NowSource[] = [];
  const call = String(station.callSign ?? '').toUpperCase().replace(/-(FM|AM)(-\d)?$/, '');
  const mount = tritonMount(station.url);
  if (mount) out.push({ url: `https://np.tritondigital.com/public/nowplaying?mountName=${mount}&numberToFetch=${RECENT}&eventType=track`, parser: 'triton', ttl: SONGS_TTL });
  if (SIMARD[call]) out.push({ url: `https://${SIMARD[call]}/jouees-recemment`, parser: 'simard', ttl: SONGS_TTL });
  if (ARSENAL[call]) out.push({ url: `https://${ARSENAL[call]}/api/fetch-programmation?date=${encodeURIComponent(quebecDay(now))}`, parser: 'arsenal', ttl: SHOW_TTL });
  if (OTHERS[call]) out.push(OTHERS[call]);
  return out;
}

// ------------------------------------------------------------------ lecture des réponses

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
  const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
});

/** Une ligne propre : pas d'espaces doubles, et un texte crié en majuscules (plusieurs mots) redevient lisible. */
export function tidyText(value: unknown): string {
  const t = decode(String(value ?? '')).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!/\s/.test(t) || /\p{Ll}/u.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-("/])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

const json = (text: string): any => { try { return JSON.parse(text); } catch { return null; } };

/** Une heure écrite en heure du Québec → l'instant correspondant. */
function quebecInstant(year: number, month: number, day: number, hour: number, minute: number, now: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(now).map((x) => [x.type, Number(x.value)]));
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(now / 60_000) * 60_000;
  return Date.UTC(year, month - 1, day, hour, minute) - offset;
}

/** De la plus récente à la plus ancienne : la première est « en cours » si elle est assez fraîche, les autres sont les dernières jouées. */
function split(songs: (Song & { at: number; lasts: number })[], now: number): { song: Song | null; recent: Song[] } {
  const kept = songs.filter((s) => s.at > now - HISTORY && s.at < now + 5 * 60_000).sort((a, b) => b.at - a.at);
  const bare = ({ title, artist, at }: Song) => ({ title, artist, at });
  const current = kept[0] && now - kept[0].at <= kept[0].lasts ? kept[0] : null;
  return { song: current && bare(current), recent: kept.filter((s) => s !== current).slice(0, RECENT).map(bare) };
}

const nothing: NowPlaying = { song: null, show: null, recent: [] };

export function readSource(parser: NowParser, body: string, now = Date.now()): NowPlaying {
  switch (parser) {
    case 'triton': {
      let show: string | null = null;
      const songs = [...body.matchAll(/<nowplaying-info [^>]*timestamp="(\d+)"[^>]*>([\s\S]*?)<\/nowplaying-info>/g)].flatMap(([, stamp, inner]) => {
        const prop = (name: string) => tidyText(inner.match(new RegExp(`name="${name}"><!\\[CDATA\\[([\\s\\S]*?)\\]\\]>`))?.[1]);
        const at = Number(stamp) < 1e11 ? Number(stamp) * 1000 : Number(stamp);
        const raw = Number(prop('cue_time_duration')) || 0;
        const length = raw > 10_000 ? raw : raw * 1000;
        if (!show && now - at < 3600_000) show = prop('program_title') || null;
        const title = prop('cue_title');
        return title ? [{ title, artist: prop('track_artist_name'), at, lasts: Math.min(15 * 60_000, Math.max(6 * 60_000, length + 90_000)) }] : [];
      });
      return { ...split(songs, now), show };
    }
    case 'simard': {
      const songs = [...body.matchAll(/<div class="titre">\s*([^<]*)<br\s*\/?>\s*<strong>([^<]*)<\/strong>\s*<\/div>\s*<div class="date">\s*(\d\d)\/(\d\d)\/(\d\d) (\d\d):(\d\d)/g)]
        .map((m) => ({ title: tidyText(m[1]), artist: tidyText(m[2]), at: quebecInstant(2000 + Number(m[5]), Number(m[4]), Number(m[3]), Number(m[6]), Number(m[7]), now), lasts: 7 * 60_000 }))
        .filter((s) => s.title);
      return { ...split(songs, now), show: null };
    }
    case 'winmedia': {
      const rows = json(body);
      const songs = (Array.isArray(rows) ? rows : []).flatMap((row: any) => {
        const text = String(row?.titre ?? '');
        const when = String(row?.date ?? '').match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/);
        const cut = text.indexOf(' - ');
        // Les annonces de la station (« CFNJ, La vraie radio... ») ne sont pas des chansons ; on les garde sans titre pour savoir que la chanson d'avant est finie.
        if (!when) return [];
        const at = quebecInstant(+when[1], +when[2], +when[3], +when[4], +when[5], now);
        const jingle = cut < 0 || /CFNJ/i.test(text);
        return [{ title: jingle ? '' : tidyText(text.slice(cut + 3)), artist: jingle ? '' : tidyText(text.slice(0, cut)), at, lasts: 7 * 60_000 }];
      });
      const { song, recent } = split(songs, now);
      return { song: song?.title ? song : null, recent: recent.filter((s) => s.title), show: null };
    }
    case 'torres': {
      const o = json(body);
      const title = tidyText(o?.title);
      return { ...nothing, song: title ? { title, artist: tidyText(o?.artist), at: null } : null };
    }
    case 'leclerc':
      return { ...nothing, show: tidyText(json(body)?.currentShow?.titre) || null };
    case 'qub':
      return { ...nothing, show: tidyText(json(body)?.CurrentShow?.name) || null };
    case 'rnc':
      return { ...nothing, show: tidyText(json(body)?.data?.title) || null };
    case 'arsenal': {
      const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Toronto', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(now);
      const rows = json(body)?.programmations;
      const on = (Array.isArray(rows) ? rows : []).find((r: any) => {
        const from = String(r?.startTime ?? ''), to = String(r?.endTime ?? '');
        if (!/^\d\d:\d\d$/.test(from) || !/^\d\d:\d\d$/.test(to)) return false;
        return from <= to ? clock >= from && clock <= to : clock >= from || clock <= to;
      });
      return { ...nothing, show: tidyText(on?.title) || null };
    }
  }
}

/** « N/A » ou « Musique » ne nomment aucune émission. */
const EMPTY_SHOW = /^(n\/?a|musique|music|aucune?|-+)$/i;
const showName = (s: string | null) => (s && !EMPTY_SHOW.test(s) ? s : null);

/** Plusieurs sources pour une station : la première qui sait répond, pour la chanson, l'émission et l'historique. */
export function combine(parts: NowPlaying[]): NowPlaying {
  return {
    song: parts.find((p) => p.song)?.song ?? null,
    show: parts.map((p) => showName(p.show)).find(Boolean) ?? null,
    recent: parts.find((p) => p.recent.length)?.recent ?? [],
  };
}
