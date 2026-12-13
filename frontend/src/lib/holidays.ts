import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** Une fête en cours (Noël, Halloween...). */
export interface Holiday { key: string; name: string; icon: string }

let asked: { at: number; list: Promise<Holiday[]> } | null = null;

/** Les fêtes en cours, pour les liens du menu et du catalogue : demandées au plus une fois par quart d'heure. Rien hors des fêtes. */
export function useHolidays(enabled = true): Holiday[] {
  const [list, setList] = useState<Holiday[]>([]);
  useEffect(() => {
    if (!enabled) return;
    if (!asked || Date.now() - asked.at > 15 * 60_000) {
      asked = { at: Date.now(), list: api.get('/torrents/mine/fetes/menu').then((r) => r.data as Holiday[]).catch(() => { asked = null; return []; }) };
    }
    let alive = true;
    void asked.list.then((l) => { if (alive) setList(l); });
    return () => { alive = false; };
  }, [enabled]);
  return list;
}
