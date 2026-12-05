import { useState } from 'react';
import groups from '../lib/avatars.json';

export const avatarPath = (id: string) => `/avatars/${id}.png`;

/** Les avatars dessinés pour le site (voir tools/generer-avatars.cjs), rangés par famille : un clic choisit. */
export default function AvatarGallery({ value, onPick, disabled }: { value?: string | null; onPick: (url: string) => void; disabled?: boolean }) {
  const [tab, setTab] = useState(() => groups.find((g) => g.items.some((a) => avatarPath(a.id) === value))?.key ?? groups[0].key);
  const group = groups.find((g) => g.key === tab) ?? groups[0];
  return (
    <div className="av-gallery">
      <div className="av-tabs" role="tablist">
        {groups.map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={g.key === tab} className={`secondary${g.key === tab ? ' on' : ''}`} onClick={() => setTab(g.key)}>{g.label} <small>{g.items.length}</small></button>
        ))}
      </div>
      <div className="av-grid">
        {group.items.map((a) => {
          const url = avatarPath(a.id);
          return (
            <button key={a.id} type="button" className={value === url ? 'on' : ''} disabled={disabled} title={a.name} aria-label={a.name} aria-pressed={value === url} onClick={() => onPick(url)}>
              <img src={url} alt="" loading="lazy" decoding="async" width={64} height={64} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
