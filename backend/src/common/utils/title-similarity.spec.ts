import { isAnimation, kindOf, SimInfo, similarityTo } from './title-similarity';

const mario: SimInfo = { kind: 'film', genres: ['Animation', 'Familial', 'Aventure', 'Fantastique', 'Comédie'], sagaId: '555' };
const t = (over: Partial<SimInfo>): SimInfo => ({ kind: 'film', genres: ['Drame'], sagaId: null, ...over });

describe('ressemblance au titre de départ', () => {
  it('la même saga passe avant tout', () => expect(similarityTo(mario, t({ sagaId: '555', genres: [] }))).toBe(100));
  it('une série n\'est pas proposée à partir d\'un film', () => expect(similarityTo(mario, t({ kind: 'serie', genres: ['Animation', 'Familial'] }))).toBeNull());
  it("un film d'animation n'amène que des films d'animation", () => {
    expect(similarityTo(mario, t({ genres: ['Aventure', 'Fantastique'] }))).toBeNull();
    expect(similarityTo(mario, t({ genres: ['Animation', 'Aventure'] }))).toBeGreaterThan(0);
  });
  it("et un film en prises de vues réelles n'amène pas d'animation", () => expect(similarityTo(t({ genres: ['Aventure'] }), mario)).toBeNull());
  it('sans genre commun : refusé', () => expect(similarityTo(t({ genres: ['Horreur'] }), t({ genres: ['Drame'] }))).toBeNull());
  it('plus il y a de genres communs, plus la note est haute', () => {
    const near = similarityTo(mario, t({ genres: ['Animation', 'Familial', 'Aventure'] }))!;
    const far = similarityTo(mario, t({ genres: ['Animation', 'Horreur', 'Thriller'] }))!;
    expect(near).toBeGreaterThan(far);
  });
  it('les accents et la casse ne comptent pas', () => expect(similarityTo(t({ genres: ['Comédie'] }), t({ genres: ['comedie'] }))).toBeGreaterThan(0));
  it('une fiche de départ sans genre ne rejette rien', () => expect(similarityTo(t({ genres: [] }), t({ genres: ['Drame'] }))).toBe(0));
});

describe('kindOf et isAnimation', () => {
  it('suit la catégorie, sinon la fiche', () => {
    expect(kindOf('FILM', 'tv')).toBe('film');
    expect(kindOf(null, 'tv')).toBe('serie');
    expect(kindOf(null, null)).toBeNull();
  });
  it("reconnaît l'animation et les animés, pas « animalier »", () => {
    expect(isAnimation(['Animation'])).toBe(true);
    expect(isAnimation(['Animé'])).toBe(true);
    expect(isAnimation(['Animalier'])).toBe(false);
  });
});
