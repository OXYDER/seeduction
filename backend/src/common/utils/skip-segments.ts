/**
 * Repères « Passer l'intro » / « Passer le générique » (logique pure, testée). Les données viennent de TheIntroDB (base communautaire) : pour chaque type de segment,
 * une liste de propositions avec un indice de confiance et un nombre de contributions. On ne garde que ce qui est assez sûr et vraisemblable : mieux vaut ne rien proposer
 * que sauter au mauvais endroit.
 */
export interface Seg { startMs: number; endMs: number | null }
export interface Segments { intro: Seg | null; recap: Seg | null; credits: Seg | null; preview: Seg | null }
export type SegKind = 'intro' | 'recap' | 'credits' | 'preview';

export const NO_SEGMENTS: Segments = { intro: null, recap: null, credits: null, preview: null };

interface Raw { start_ms?: number | null; end_ms?: number | null; confidence?: number; submission_count?: number }
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Assez sûr : plusieurs contributions concordantes, ou une confiance élevée. Une seule contribution isolée de confiance moyenne ne suffit pas. */
export function trustworthy(r: Raw): boolean {
  const c = num(r.confidence), n = num(r.submission_count);
  if (c === null && n === null) return false;
  return (n ?? 0) >= 2 ? (c ?? 0) >= 0.55 : (c ?? 0) >= 0.8;
}

/** Le meilleur repère d'un type, ou null s'il n'y en a pas d'assez sûr et de vraisemblable. */
export function pickSegment(list: unknown, kind: SegKind, durationMs?: number | null): Seg | null {
  if (!Array.isArray(list)) return null;
  const dur = durationMs && durationMs > 0 ? durationMs : null;
  const scored: { seg: Seg; score: number }[] = [];
  for (const r of list as Raw[]) {
    if (!r || typeof r !== 'object' || !trustworthy(r)) continue;
    let start = num(r.start_ms), end = num(r.end_ms);
    if (kind === 'intro' || kind === 'recap') { if (start === null) start = 0; if (end === null) continue; } // ne s'arrête jamais « à la fin » : douteux
    else { if (start === null) continue; if (end !== null && dur && end > dur) end = dur; }
    if (start < 0 || (end !== null && end <= start)) continue;
    if (dur && start >= dur) continue;
    if (kind === 'intro' || kind === 'recap') {
      const len = (end as number) - start;
      if (len < 5_000 || len > 6 * 60_000) continue;               // trop court ou trop long pour être une intro
      if (dur && (end as number) > dur * 0.6) continue;            // une intro n'est pas dans la seconde moitié
    } else if (dur && start < dur * 0.4) continue;                 // un générique ne commence pas avant 40 % de la durée
    if (kind === 'credits' && dur && dur - start < 10_000) continue; // il faut laisser le temps de cliquer
    const c = num(r.confidence) ?? 0.5, n = num(r.submission_count) ?? 1;
    scored.push({ seg: { startMs: Math.round(start), endMs: end === null ? null : Math.round(end) }, score: c * (1 + Math.log(Math.max(1, n))) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.seg ?? null;
}

/** Réponse de TheIntroDB (`/v4/media`) → les quatre repères utilisables. */
export function parseSegments(body: any, durationMs?: number | null): Segments {
  if (!body || typeof body !== 'object') return NO_SEGMENTS;
  return {
    intro: pickSegment(body.intro, 'intro', durationMs), recap: pickSegment(body.recap, 'recap', durationMs),
    credits: pickSegment(body.credits, 'credits', durationMs), preview: pickSegment(body.preview, 'preview', durationMs),
  };
}

export const hasAnySegment = (s: Segments) => !!(s.intro || s.recap || s.credits || s.preview);

/** Repères déjà enregistrés, relus pour un fichier de cette durée : mêmes règles de vraisemblance (une intro n'est pas dans la seconde moitié, un générique laisse le temps de cliquer...). */
export function fitSegments(s: Segments, durationMs?: number | null): Segments {
  const fit = (seg: Seg | null, kind: SegKind) => (seg ? pickSegment([{ start_ms: seg.startMs, end_ms: seg.endMs, confidence: 1, submission_count: 99 }], kind, durationMs) : null);
  return { intro: fit(s.intro, 'intro'), recap: fit(s.recap, 'recap'), credits: fit(s.credits, 'credits'), preview: fit(s.preview, 'preview') };
}

/** Relit ce qui est enregistré en base (JSON) en un Segments sûr, quel que soit son contenu. */
export function readStored(raw: unknown): Segments {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const seg = (v: any): Seg | null => (v && typeof v.startMs === 'number' && Number.isFinite(v.startMs) && (v.endMs === null || typeof v.endMs === 'number') ? { startMs: v.startMs, endMs: v.endMs } : null);
  return { intro: seg(o.intro), recap: seg(o.recap), credits: seg(o.credits), preview: seg(o.preview) };
}
