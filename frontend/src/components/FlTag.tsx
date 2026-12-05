import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** Ce qui rend tout gratuit pour moi en ce moment : un freeleech de tout le site, ou mon freeleech personnel (cadeau de bienvenue, récompense). */
interface FreeNow { until: string | null; accountUntil: string | null }

let ask: { at: number; p: Promise<FreeNow | null> } | null = null;
function askFreeNow(): Promise<FreeNow | null> {
  if (!ask || Date.now() - ask.at > 60_000) ask = { at: Date.now(), p: api.get('/bonus/freeleech').then((r) => r.data as FreeNow).catch(() => null) };
  return ask.p;
}

function useFreeNow() {
  const [state, setState] = useState<FreeNow | null>(null);
  useEffect(() => { let off = false; void askFreeNow().then((v) => { if (!off) setState(v); }); return () => { off = true; }; }, []);
  return state;
}

const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const live = (iso: string | null | undefined) => (iso && new Date(iso).getTime() > Date.now() ? iso : null);

/** Pourquoi ce torrent ne compte pas dans le ratio (null : il compte). */
function freeReason(t: { freeleech?: boolean }, now: FreeNow | null): string | null {
  if (t.freeleech) return 'Ce torrent est en freeleech';
  const site = live(now?.until);
  if (site) return `Freeleech sur tout le site jusqu'au ${when(site)}`;
  const mine = live(now?.accountUntil);
  return mine ? `Ton freeleech personnel court jusqu'au ${when(mine)}` : null;
}

/** La petite pastille des listes. */
export default function FlTag({ t }: { t: { freeleech?: boolean } }) {
  const why = freeReason(t, useFreeNow());
  if (!why) return null;
  return <span className="badge freeleech fl-tag" title={`${why} : le télécharger ne compte pas dans ton ratio.`}>FREELEECH</span>;
}

/** La ligne explicite de la fiche d'un torrent. `tokenUntil` : un jeton freeleech posé sur ce torrent. */
export function FlNotice({ t, tokenUntil }: { t: { freeleech?: boolean }; tokenUntil?: string | null }) {
  const now = useFreeNow();
  const token = live(tokenUntil);
  const why = freeReason(t, now) ?? (token ? `Ton jeton freeleech couvre ce torrent jusqu'au ${when(token)}` : null);
  if (!why) return null;
  return (
    <div className="fl-notice" role="note">
      <span className="badge freeleech fl-tag" aria-hidden="true">FREELEECH</span>
      <span><b>{why}.</b> Le télécharger ne compte pas dans ton ratio ; ce que tu envoies compte toujours, et les règles de seed restent les mêmes.</span>
    </div>
  );
}
