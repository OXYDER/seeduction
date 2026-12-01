import { setSyncOffset, useLiveDelay, useSyncOffset } from '../lib/liveSync';

/**
 * Réglage de la synchronisation du chrono, du score et de la sirène avec l'image du direct : le score de la LNH et l'image de la télé n'ont pas exactement le même retard.
 * « + » retarde ce que le site affiche (à utiliser si le chrono ou le but arrive avant l'image), « − » l'avance. Le réglage est gardé sur cet appareil.
 */
export default function SyncOffset() {
  const delay = useLiveDelay();
  const offset = useSyncOffset();
  const btn = { padding: '2px 8px', fontSize: 12 } as const;
  return (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
      <span>Retard appliqué : <strong>{delay > 0 ? `${Math.round(delay / 1000)} s` : 'aucun (l\'image ne joue pas)'}</strong></span>
      <span className="row" style={{ gap: 4, alignItems: 'center' }}>
        <button type="button" className="secondary" style={btn} onClick={() => setSyncOffset(offset - 5)} title="Avancer de 5 secondes">−5</button>
        <button type="button" className="secondary" style={btn} onClick={() => setSyncOffset(offset - 1)} title="Avancer d'une seconde : le chrono arrive trop tard">−1</button>
        <span style={{ minWidth: 54, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }} title="Ajustement manuel">{offset > 0 ? '+' : ''}{offset} s</span>
        <button type="button" className="secondary" style={btn} onClick={() => setSyncOffset(offset + 1)} title="Retarder d'une seconde : le chrono arrive avant l'image">+1</button>
        <button type="button" className="secondary" style={btn} onClick={() => setSyncOffset(offset + 5)} title="Retarder de 5 secondes">+5</button>
        {offset !== 0 && <button type="button" className="secondary" style={btn} onClick={() => setSyncOffset(0)}>remettre</button>}
      </span>
    </div>
  );
}
