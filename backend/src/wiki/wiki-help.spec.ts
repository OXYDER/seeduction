import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { HELP_ALIASES, HELP_ASKS, HELP_POPULAR, HELP_SUMMARIES, HELP_THEMES, SPLITS, cutSections } from './wiki-help';
import { WIKI_SEED } from './wiki-seed';
import { WikiIndex, oneTypo } from './wiki-search';
import { SUBHEADS } from './wiki-subheads';

const members = WIKI_SEED.filter((c) => c.slug !== 'guides-staff');
const all = members.flatMap((c) => c.articles);
const slugs = new Set(all.map((a) => a.slug));
const planned = HELP_THEMES.flatMap((t) => t.groups.flatMap((g) => g.slugs));

describe('plan du centre d\'aide', () => {
  it('place chaque article une seule fois, avec sa réponse courte', () => {
    expect(planned.length).toBe(new Set(planned).size);
    expect(all.map((a) => a.slug).sort()).toEqual([...planned].sort());
    expect(planned.filter((s) => !HELP_SUMMARIES[s])).toEqual([]);
    expect(Object.keys(HELP_SUMMARIES).filter((s) => !slugs.has(s))).toEqual([]);
  });

  it('les questions de l\'accueil et les anciennes adresses mènent à un article', () => {
    expect(HELP_POPULAR.filter((p) => !slugs.has(p.slug))).toEqual([]);
    expect(Object.entries(HELP_ALIASES).filter(([old, to]) => !slugs.has(to) || slugs.has(old))).toEqual([]);
  });

  it('le découpage des longs guides ne perd aucune section et toutes les sections attendues existent', () => {
    // chaque titre annoncé se retrouve dans la page qui le reçoit
    for (const targets of Object.values(SPLITS)) {
      for (const [to, heads] of Object.entries(targets)) {
        const titles = cutSections(all.find((a) => a.slug === to)!.content).sections.map((s) => s.title);
        expect(heads.filter((h) => !titles.some((t) => t.startsWith(h)))).toEqual([]);
      }
    }
  });

  it('les doublons réunis gardent leur texte', () => {
    const ratio = all.find((a) => a.slug === 'guide-ratio-seed')!;
    expect(ratio.content).toContain('L\'essentiel');
    expect(ratio.content).toContain('Période de grâce');
    expect(ratio.supersedes).toContain('comprendre-le-ratio');
  });

  it('chaque bouton « ? » du site ouvre un article qui existe', () => {
    const file = join(__dirname, '../../../frontend/src/lib/helpLinks.ts');
    if (!existsSync(file)) return; // image du serveur seule : le code du site n'est pas là
    const used = [...readFileSync(file, 'utf8').matchAll(/'(guide-[a-z0-9-]+|[a-z]+(?:-[a-z]+)+)'\]/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(20);
    expect(used.filter((s) => !slugs.has(s))).toEqual([]);
  });
});

describe('recherche sur le contenu réel', () => {
  const index = new WikiIndex(members.flatMap((c) => c.articles.map((a) => ({
    id: a.slug, slug: a.slug, title: a.title, keywords: [a.keywords, HELP_SUMMARIES[a.slug]].filter(Boolean).join(', '), content: a.content, isFaq: !!a.isFaq, category: c.name, asks: HELP_ASKS[a.slug],
  }))));
  const top = (q: string) => index.search(q, 3, 1).map((h) => h.slug);

  it.each([
    ['pourquoi mon ratio baisse', 'guide-ratio-seed'],
    ['c\'est quoi un hit and run', 'hit-and-run'],
    ['ma passkey a été partagée', 'guide-passkey'],
    ['puis-je utiliser un vpn', 'guide-vpn'],
    ['comment installer sur ma télé', 'guide-installer-sdtv'],
    ['comment brancher sonarr', 'guide-sonarr'],
    ['écouter la radio', 'guide-radio'],
    ['écouter un balado', 'guide-balados'],
    ['écouter un album', 'guide-musique'],
    ['référence api torznab', 'guide-api-reference'],
  ])('« %s »', (question, slug) => {
    expect(top(question)).toContain(slug);
  });

  // La formulation des membres : l'article attendu doit sortir en premier.
  it.each([
    ['comment télécharger un film', 'guide-telecharger'],
    ['quel client torrent utiliser', 'guide-premiers-pas'],
    ['mon torrent ne démarre pas', 'guide-reanimation'],
    ['demander un film', 'guide-demandes'],
    ['les sous titres ne marchent pas', 'guide-sdtv-lecture'],
    ['changer la langue audio', 'guide-sdtv-lecture'],
    ['mode clair', 'guide-personnaliser'],
    ['changer mon avatar', 'guide-profil'],
    ['devenir uploader', 'guide-uploadeur'],
    ['signaler un torrent', 'guide-signaler'],
    ['bloquer quelqu un', 'guide-signaler'],
    ['supprimer mon compte', 'guide-compte-securite'],
    ['gagner de l upload', 'guide-points-bonus'],
    ['regarder le hockey', 'guide-direct'],
    ['comment inviter un ami', 'guide-parrainage'],
    ['je suis pas connectable', 'guide-port-connectable'],
  ])('« %s » donne d\'abord le bon article', (question, slug) => {
    expect(top(question)[0]).toBe(slug);
  });

  it('les formulations visent des articles qui existent', () => {
    expect(Object.keys(HELP_ASKS).filter((s) => !slugs.has(s))).toEqual([]);
  });

  it('pardonne une faute de frappe', () => {
    expect(oneTypo('freeleech', 'freleech')).toBe(true);
    expect(oneTypo('ratio', 'raito')).toBe(true);
    expect(oneTypo('ratio', 'radio')).toBe(true);
    expect(oneTypo('ratio', 'ratios2')).toBe(false);
    expect(top('freleech')).toContain('freeleech');
  });
});

describe('lisibilité de l\'aide', () => {
  const articles = WIKI_SEED.flatMap((c) => c.articles);

  it('place chaque intertitre prévu, sans créer de nouvelle section', () => {
    for (const [slug, list] of Object.entries(SUBHEADS)) {
      const article = articles.find((a) => a.slug === slug);
      expect([slug, !!article]).toEqual([slug, true]);
      for (const [start, heading] of list) {
        expect([slug, start, article!.content.includes(`[b]${heading}[/b]\n`)]).toEqual([slug, start, true]);
        expect([slug, cutSections(article!.content).sections.some((s) => s.title === heading)]).toEqual([slug, false]);
      }
    }
  });

  const frontend = join(__dirname, '../../../frontend/src/lib/sentences.ts');
  (existsSync(frontend) ? it : it.skip)('découpe en courts paragraphes sans changer le texte', () => {
    const { reflow, splitSentences, BREAK, HEAD_OPEN, HEAD_CLOSE } = require('../../../frontend/src/lib/sentences');
    expect(splitSentences('Un. Deux (voir ci-bas. Vraiment) trois. « Quatre. Cinq » six. 1. Sept')).toHaveLength(3);
    const flat = (t: string) => t.split(BREAK).join(' ').split(HEAD_OPEN).join('').split(HEAD_CLOSE).join('').replace(/\[\/?b\]/g, '').replace(/\s+/g, ' ').trim();
    for (const a of articles) expect([a.slug, flat(reflow(a.content))]).toEqual([a.slug, flat(a.content)]);
  });
});
