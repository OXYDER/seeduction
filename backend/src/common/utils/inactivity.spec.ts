import { EMPTY_CYCLE, inactivityStep, lossPercent, pointsLost, type Cycle } from './inactivity';

const DAY = 86_400_000;
const start = new Date('2027-01-01T14:20:00Z');
const day = (n: number) => new Date(start.getTime() + n * DAY);

/** Fait passer la tâche chaque jour et note ce qu'elle envoie ; `mailDown` : jours où l'envoi échoue. */
function run(days: number, mailDown: (d: number) => boolean = () => false, from = 0) {
  let cycle: Cycle = EMPTY_CYCLE;
  const sent: { day: number; step: string; deadline: number }[] = [];
  for (let d = from; d <= days; d++) {
    const r = inactivityStep(day(d), start, cycle);
    cycle = r.cycle;
    if (!r.step || mailDown(d)) continue;
    sent.push({ day: d, step: r.step, deadline: Math.round((r.deadline.getTime() - start.getTime()) / DAY) });
    if (r.step !== 'disable') cycle = { ...cycle, deadline: r.deadline, [`${r.step}At`]: day(d) };
    else break;
  }
  return sent;
}

describe('Inactivité', () => {
  it('avertit à 30, 60 et 83 jours, puis désactive à 90', () => {
    expect(run(120)).toEqual([
      { day: 30, step: 'warn1', deadline: 90 }, { day: 60, step: 'warn2', deadline: 90 },
      { day: 83, step: 'warn3', deadline: 90 }, { day: 90, step: 'disable', deadline: 90 },
    ]);
  });

  it('ne désactive jamais tant que les avertissements n’ont pas pu partir, et repousse la date', () => {
    expect(run(200, () => true)).toEqual([]);
    const late = run(300, (d) => d < 100);
    expect(late.map((s) => s.step)).toEqual(['warn1', 'warn2', 'warn3', 'disable']);
    expect(late[0]).toEqual({ day: 100, step: 'warn1', deadline: 160 });
    expect(late[3].day).toBeGreaterThanOrEqual(late[0].deadline);
    expect(late[3].day - late[2].day).toBeGreaterThanOrEqual(7);
  });

  it('donne toute la séquence à un membre déjà absent depuis longtemps (il partageait)', () => {
    const s = run(400, () => false, 200);
    expect(s[0]).toEqual({ day: 200, step: 'warn1', deadline: 260 });
    expect(s[3]).toEqual({ day: 260, step: 'disable', deadline: 260 });
  });

  it('repart de zéro quand le membre revient', () => {
    const cycle: Cycle = { idleSince: start, deadline: day(90), warn1At: day(30), warn2At: day(60), warn3At: day(83) };
    const r = inactivityStep(day(91), day(85), cycle);
    expect(r.step).toBeNull();
    expect(r.cycle.warn1At).toBeNull();
  });

  it('retire 25 % puis 50 % des points gagnés, jamais ceux d’un don', () => {
    expect(lossPercent(1)).toBe(25);
    expect(lossPercent(2)).toBe(50);
    expect(pointsLost(1000, 200, 25)).toBe(200);
    expect(pointsLost(100, 500, 50)).toBe(0);
  });
});
