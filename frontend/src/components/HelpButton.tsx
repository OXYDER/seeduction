import { Link, matchPath, useLocation } from 'react-router-dom';
import { HELP_LINKS } from '../lib/helpLinks';

/** « ? Aide » sur chaque page : ouvre directement l'article qui l'explique. */
export default function HelpButton() {
  const { pathname } = useLocation();
  const hit = HELP_LINKS.find(([path]) => matchPath({ path, end: true }, pathname));
  if (!hit) return null;
  const to = hit[1].startsWith('?') ? `/wiki${hit[1]}` : `/wiki/${hit[1]}`;
  return (
    <div className="help-fab-row">
      <Link to={to} className="help-fab" title="Aide sur cette page" aria-label="Aide sur cette page"><b aria-hidden>?</b> Aide</Link>
    </div>
  );
}
