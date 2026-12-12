import { bestProposal, titleTokens } from './review-proposals';

const s = (id: string, title: string, subtitle: string) => ({ id, title, subtitle, thumbnail: null });

describe('À vérifier : propositions de fiches', () => {
  it('le film du studio est proposé, pas les scènes « Part 1 / Part 2 » ni le studio', () => {
    const p = bestProposal(
      { title: 'Meggan Does Malibu', year: 2009, suggestions: [s('studio:1:Nineteen', 'Nineteen', '🏢 Studio'), s('movie:1', 'Meggan Does Malibu', 'Film · Vivid · 2009'), s('scene:2', 'Meggan Does Malibu - Part 1', 'Scène · Nineteen · 2009')] },
      '[Vivid].Meggan.Does.Malibu.2009.XXX.720p.WEB.H264-NOTAG',
    );
    expect(p?.suggestion.id).toBe('movie:1');
    expect(p?.level).toBe('exact');
  });

  it('même studio : trois ans d\'écart acceptés, « probable » seulement', () => {
    const p = bestProposal({ title: 'Love Addiction', year: 2006, suggestions: [s('movie:9', 'Love Addiction', 'Film · Sarava Productions · 2009')] }, '[Sarava.Productions].Love.Addiction.2006.XXX.720p.WEB.H264-NOTAG');
    expect(p?.suggestion.id).toBe('movie:9');
    expect(p?.level).toBe('probable');
  });

  it('autre studio : trois ans d\'écart refusés', () => {
    expect(bestProposal({ title: 'Love Addiction', year: 2006, suggestions: [s('movie:9', 'Love Addiction', 'Film · Autre Studio · 2009')] }, '[Sarava.Productions].Love.Addiction.2006.XXX.720p-GRP')).toBeNull();
  });

  it('un titre traduit presque pareil est « probable »', () => {
    const p = bestProposal({ title: 'Rocco: Sex Analyst 3', year: 2018, suggestions: [s('movie:5', 'Rocco - Der Sex-Analyst 3', 'Film · MMV · 2017')] }, '[Evil.Angel].Rocco:.Sex.Analyst.3.2018.XXX.720p.WEB.H264-NOTAG');
    expect(p?.suggestion.id).toBe('movie:5');
    expect(p?.level).toBe('probable');
  });

  it('les numéros doivent être les mêmes', () => {
    expect(bestProposal({ title: 'Anal Academy 2', year: 2015, suggestions: [s('movie:1', 'Anal Academy', 'Film · X · 2015')] }, 'Anal.Academy.2.2015.XXX.720p-GRP')).toBeNull();
    expect(bestProposal({ title: 'Anal Academy', year: 2015, suggestions: [s('movie:2', 'Anal Academy II', 'Film · X · 2015')] }, 'Anal.Academy.2015.XXX.720p-GRP')).toBeNull();
    expect(bestProposal({ title: 'Anal Academy 2', year: 2015, suggestions: [s('movie:3', 'Anal Academy II', 'Film · X · 2015')] }, 'Anal.Academy.2.2015.XXX.720p-GRP')?.suggestion.id).toBe('movie:3');
  });

  it('studio écrit devant le titre dans la release', () => {
    const p = bestProposal({ title: 'Raven Productions Give Granny Some BBC 2', year: 2026, suggestions: [s('movie:7', 'Give Granny Some BBC 2', 'Film · Raven Productions · 2026')] }, 'Raven.Productions.Give.Granny.Some.BBC.2.1080p.2026.mp4');
    expect(p?.suggestion.id).toBe('movie:7');
  });

  it('deux fiches presque aussi bonnes : aucune proposition', () => {
    expect(bestProposal({ title: 'Blind Date', year: null, suggestions: [s('movie:1', 'Blind Date', 'Film · A · 2017'), s('movie:2', 'Blind Date', 'Film · B · 2017')] }, 'Blind.Date.mp4')).toBeNull();
  });

  it('un titre différent n\'est jamais proposé', () => {
    expect(bestProposal({ title: 'Give Granny Some BBC 2', year: 2026, suggestions: [s('movie:1', 'Totally Other Film', 'Film · X · 2026')] }, 'Give.Granny.Some.BBC.2.2026.mp4')).toBeNull();
    expect(bestProposal({ title: '', suggestions: [] }, 'x')).toBeNull();
  });

  it('normalise accents, articles, « & » et chiffres romains', () => {
    expect(titleTokens('Les Évadés & Co III')).toEqual(['evades', 'and', 'co', '3']);
  });
});
