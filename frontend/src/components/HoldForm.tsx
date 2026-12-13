import { useState } from 'react';
import { HOLD_REASONS, type HoldRequest } from '../lib/holdReasons';

/**
 * Staff : demander une modification au membre. Le torrent est mis en suspens (il reste « en attente » mais sort de la file à examiner) et le membre reçoit
 * une notification avec les motifs et ton message ; il corrige puis renvoie le torrent en validation.
 */
export default function HoldForm({ onConfirm, onCancel, busy }: { onConfirm: (hold: HoldRequest) => void; onCancel: () => void; busy?: boolean }) {
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const toggle = (k: string) => setReasons((r) => (r.includes(k) ? r.filter((x) => x !== k) : [...r, k]));
  const [auto, setAuto] = useState(true);
  const ready = reasons.length > 0 || note.trim().length > 0;
  const seedOnly = reasons.length === 1 && reasons[0] === 'noseed';
  return (
    <div className="reject-box hold-box">
      <strong>⏸ Demander une modification au membre</strong>
      <div className="hold-reasons">
        {Object.entries(HOLD_REASONS).map(([k, label]) => (
          <label key={k} className="hold-reason"><input type="checkbox" checked={reasons.includes(k)} onChange={() => toggle(k)} /> {label}</label>
        ))}
      </div>
      {seedOnly && <label className="hold-reason"><input type="checkbox" checked={auto} onChange={() => setAuto(!auto)} /> 📡 Approuver automatiquement dès que le seed apparaît</label>}
      {reasons.length > 1 && reasons.includes('noseed') && <span className="muted" style={{ fontSize: 12 }}>Pas d'approbation automatique : il y a aussi autre chose à corriger.</span>}
      <textarea value={note} maxLength={600} rows={3} placeholder="Message au membre (facultatif si un motif est coché) : explique quoi corriger" onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} />
      <div className="row" style={{ gap: 6 }}>
        <button type="button" disabled={busy || !ready} onClick={() => onConfirm({ reasons, note, approveOnSeed: seedOnly && auto })}>⏸ Mettre en suspens et prévenir le membre</button>
        <button type="button" className="secondary" onClick={onCancel}>Annuler</button>
        <span className="muted" style={{ fontSize: 12 }}>Le membre est notifié ; le torrent revient dans ta file quand il l'a corrigé.</span>
      </div>
    </div>
  );
}
