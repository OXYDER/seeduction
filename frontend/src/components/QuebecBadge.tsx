import { Link } from 'react-router-dom';

/** Écusson d'une production d'ici sur la page d'un torrent : mène à la section Québec Only. Bleu du drapeau, lisible sur tous les thèmes. */
export default function QuebecBadge() {
  return (
    <div style={{ margin: '4px 0 10px' }}>
      <Link
        to="/browse?quebec=all"
        title="Voir toutes les productions québécoises"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 16px', borderRadius: 999, background: '#003da5', border: '1px solid rgba(255,255,255,0.45)', color: '#fff', fontWeight: 800, fontSize: 14, textDecoration: 'none' }}
      >
        <span aria-hidden="true" style={{ fontSize: 18 }}>⚜️</span> Production québécoise
      </Link>
    </div>
  );
}
