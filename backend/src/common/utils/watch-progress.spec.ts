import { classifyPlayed, isFinished, isResumable, nextEpisodes, numOf, numVariants, pickRelease, seriesTitleOf } from './watch-progress';

describe('continuer à regarder', () => {
  it('reconnaît un épisode terminé ou à reprendre', () => {
    expect(isFinished({ positionSeconds: 2570, durationSeconds: 2600 })).toBe(true); // 30 s de la fin
    expect(isFinished({ positionSeconds: 2400, durationSeconds: 2600 })).toBe(false); // 92 % : plus assez
    expect(isFinished({ positionSeconds: 2480, durationSeconds: 2600 })).toBe(true); // 95 %
    expect(isFinished({ positionSeconds: 1000, durationSeconds: 2600 })).toBe(false);
    expect(isFinished({ positionSeconds: 5000, durationSeconds: null })).toBe(false);
    expect(isResumable({ positionSeconds: 100, durationSeconds: 2600 })).toBe(false); // à peine commencé
    expect(isResumable({ positionSeconds: 1000, durationSeconds: 2600 })).toBe(true);
    expect(isResumable({ positionSeconds: 2590, durationSeconds: 2600 })).toBe(false); // fini
  });
  it('le repère du générique décide quand on l\'a', () => {
    const p = { positionSeconds: 2400, durationSeconds: 2700 }; // 89 %, 5 min de la fin
    expect(isFinished(p)).toBe(false); // sans repère : pas assez avancé
    expect(isFinished(p, 2350)).toBe(true); // le générique avait commencé à 2350 s
    expect(isFinished(p, 2500)).toBe(false); // il n'avait pas encore commencé
    expect(isFinished({ positionSeconds: 300, durationSeconds: 2700 }, 200)).toBe(false); // repère aberrant (début d'épisode) : ignoré
    expect(classifyPlayed(p, { series: true, playingNow: false, creditsStartSeconds: 2350 })).toBe('finished'); // plus de 2 min de la fin, mais déjà au générique
    expect(classifyPlayed(p, { series: false, playingNow: false, creditsStartSeconds: 2350 })).toBe('resume'); // un film : jamais
  });
  it('classe une lecture : à reprendre, terminée (on propose la suite) ou à peine ouverte', () => {
    const ep = { series: true, playingNow: false };
    expect(classifyPlayed({ positionSeconds: 1000, durationSeconds: 2600 }, ep)).toBe('resume');
    expect(classifyPlayed({ positionSeconds: 2590, durationSeconds: 2600 }, ep)).toBe('finished'); // quelques secondes de la fin : le suivant
    expect(classifyPlayed({ positionSeconds: 2480, durationSeconds: 2600 }, ep)).toBe('finished'); // 95 %
    expect(classifyPlayed({ positionSeconds: 60, durationSeconds: 2600 }, ep)).toBe('resume'); // un épisode de série entamé se retrouve dès 15 s
    expect(classifyPlayed({ positionSeconds: 5, durationSeconds: 2600 }, ep)).toBe('ignore'); // ouvert par erreur : ne cache pas l'épisode d'avant
    expect(classifyPlayed({ positionSeconds: 60, durationSeconds: 6000 }, { series: false, playingNow: false })).toBe('ignore'); // film : 2 minutes
    expect(classifyPlayed({ positionSeconds: 2590, durationSeconds: 2600 }, { series: false, playingNow: false })).toBe('ignore'); // film terminé
    expect(classifyPlayed({ positionSeconds: 3, durationSeconds: 2600 }, { series: true, playingNow: true })).toBe('resume');
  });
  it('lit les numéros de saison et d\'épisode', () => {
    expect(numOf('05')).toBe(5);
    expect(numOf('S02')).toBe(2);
    expect(numOf(null)).toBeNull();
    expect(numOf('')).toBeNull();
    expect(numVariants(5)).toEqual(['5', '05']);
    expect(numVariants(12)).toEqual(['12', '12']);
  });
  it('propose l\'épisode suivant puis le début de la saison suivante', () => {
    expect(nextEpisodes(1, 5)).toEqual([{ season: 1, episode: 6 }, { season: 2, episode: 1 }]);
  });
  it('extrait le titre de la série', () => {
    expect(seriesTitleOf('Youth.S01E05.MULTI.AD.2160p.WEB.AC3.5.1.H265-MTLQC')).toBe('Youth');
    expect(seriesTitleOf('Le.Gros.Laboratoire.S07E05.FRENCH.1080p-SiC')).toBe('Le Gros Laboratoire');
    expect(seriesTitleOf('Un film sans épisode 2024')).toBe('Un film sans épisode 2024');
  });
  it('choisit la release la plus proche de ce que le membre regardait', () => {
    const a = { id: 'a', resolution: '1080p', language: 'MULTI.VFF', seeders: 1 };
    const b = { id: 'b', resolution: '2160p', language: 'MULTI.VFF', seeders: 9 };
    const c = { id: 'c', resolution: '1080p', language: 'VFQ', seeders: 0 };
    expect(pickRelease([a, b, c], { resolution: '1080p', language: 'MULTI.VFF' })?.id).toBe('a');
    expect(pickRelease([b, c], { resolution: '2160p' })?.id).toBe('b');
    expect(pickRelease([], {})).toBeNull();
  });
});
