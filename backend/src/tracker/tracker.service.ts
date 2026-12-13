import { Injectable, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { isRobot, isShutOut } from '../common/utils/account-state';
import { vodDownloadIsFree } from '../common/utils/vod-gate';
import { vodPlays } from '../common/utils/vod-plays';
import { PrismaService } from '../common/prisma.service';
import { PeerEvent } from '@prisma/client';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AntiCheatService } from '../anticheat/anticheat.service';
import { ANNOUNCE_INTERVAL_SECONDS, dropHnrWarnings, ECONOMY, reseedReward, SEED_FRESH_MS } from '../common/utils/economy';
import { isStaffRole } from '../common/utils/staff-2fa';
import { setSource } from '../common/utils/ledger';
import { DELETED_USER_ID } from '../admin/account-deletion.service';
import { LivePeer, PeerStore } from './peer-store.service';

export interface AnnounceParams {
  infoHash: string;   // hex
  peerId: string;
  passkey: string;
  ip: string;
  port: number;
  uploaded: number;
  downloaded: number;
  left: number;
  event?: 'started' | 'stopped' | 'completed';
  numwant?: number;
  compact?: boolean;
  // Announce venant du lecteur Seeduction (desktop) plutôt que du navigateur : c'est un vrai client BitTorrent
  // (WebTorrent) qui continue de seeder après la lecture, donc il est soumis aux mêmes règles hit & run qu'un
  // téléchargement classique. Le flag sert uniquement à alimenter un compteur séparé pour les statistiques.
  viaStream?: boolean;
  /** Lecture du catalogue « Seeduction TV » (app Android) : le téléchargement n'est pas compté pour le spectateur, s'il y a droit (donateur, fondateur, uploader ; voir common/utils/vod.ts). */
  vod?: boolean;
  /** User-Agent du client (anti-triche : cohérence avec le peer_id). */
  userAgent?: string;
}

/** Colonnes du torrent utiles à un announce (les autres, comme la description ou le NFO, pèsent des dizaines de ko et ne servent à rien ici : un announce arrive des milliers de fois par jour). */
const ANNOUNCE_TORRENT = { id: true, name: true, size: true, createdAt: true, uploaderId: true, freeleech: true, doubleUpload: true, status: true, diedAt: true, revivedByUserId: true, seeders: true, leechers: true, zeroSeedersSince: true, updatedAt: true } as const;
/** Quand rien n'a changé, la ligne du torrent n'est pas réécrite à chaque announce : au plus une fois par ce délai (elle sert à trier par « activité »). */
const TOUCH_EVERY_MS = 10 * 60_000;
/**
 * Un client qui ré-annonce le même pair, sans événement, avant ce délai reçoit sa réponse depuis la mémoire, sans toucher à la base.
 * Rien n'est perdu : ses compteurs sont cumulatifs, la prochaine annonce traitée reprend toute la différence.
 */
export const REPEAT_MS = 5 * 60_000;
const FLOOD_SECONDS = 120;
const FLOOD_NOTE_EVERY_MS = 30 * 60_000;
const SUMMARY_EVERY_MS = 10 * 60_000;

interface KnownMember { id: string; username: string; role: string; profileType?: string; at: number }

/** Valeur d'un client BitTorrent rendue sûre pour la base (un octet nul ferait échouer toute l'écriture groupée). */
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '');
const cleanBytes = (v: number) => (Number.isFinite(v) && v > 0 ? Math.min(Math.trunc(v), Number.MAX_SAFE_INTEGER) : 0);

const EVENT_MAP: Record<string, PeerEvent> = {
  started: PeerEvent.STARTED,
  stopped: PeerEvent.STOPPED,
  completed: PeerEvent.COMPLETED,
};

const ANNOUNCE_INTERVAL = ANNOUNCE_INTERVAL_SECONDS; // 30 min — cadence conseillée aux clients

@Injectable()
export class TrackerService {
  private readonly logger = new Logger(TrackerService.name);
  /** Passkey et info_hash vus récemment par le chemin complet : de quoi répondre à une annonce répétée sans interroger la base. */
  private members = new Map<string, KnownMember>();
  private torrentIds = new Map<string, string>();
  private floodNoted = new Map<string, number>();
  private window = { since: Date.now(), total: 0, repeats: 0, members: new Map<string, { name: string; n: number; torrents: Set<string>; client: string }>() };

  constructor(private prisma: PrismaService, private settings: SettingsService, private notifications: NotificationsService, private anticheat: AntiCheatService, private store: PeerStore) {}

  /** Résumé toutes les 10 minutes dans les journaux : combien d'annonces, et quels comptes en envoient le plus (un client qui martèle le tracker se voit tout de suite). */
  private tally(member: KnownMember, torrentId: string, userAgent: string | undefined, repeat: boolean) {
    const w = this.window;
    w.total++;
    if (repeat) w.repeats++;
    let m = w.members.get(member.id);
    if (!m) w.members.set(member.id, (m = { name: member.username, n: 0, torrents: new Set(), client: cleanText(userAgent, 40) }));
    m.n++;
    m.torrents.add(torrentId);
    const elapsed = Date.now() - w.since;
    if (elapsed < SUMMARY_EVERY_MS) return;
    const top = [...w.members.values()].sort((x, y) => y.n - x.n).slice(0, 5)
      .map((x) => `${x.name} ${x.n} (${x.torrents.size} torrents, une annonce par torrent toutes les ${Math.round((elapsed / 1000) * x.torrents.size / x.n)} s, ${x.client || 'client inconnu'})`).join(' ; ');
    this.logger.log(`Annonces sur ${Math.round(elapsed / 60_000)} min : ${w.total} (${(w.total / (elapsed / 1000)).toFixed(1)}/s), dont ${w.repeats} répétées sans écriture. Plus actifs : ${top}`);
    this.window = { since: Date.now(), total: 0, repeats: 0, members: new Map() };
  }

  /** Au plus `numwant` autres pairs du torrent. */
  private otherPeers(torrentId: string, peerId: string, numwant: number | undefined) {
    const wanted = Math.max(0, Math.min(Number.isFinite(numwant) ? (numwant as number) : 50, 100));
    const peers: { ip: string; port: number; peerId: string }[] = [];
    for (const p of this.store.loaded(torrentId)?.values() ?? []) {
      if (peers.length >= wanted) break;
      if (p.peerId !== peerId) peers.push({ ip: p.ip, port: p.port, peerId: p.peerId });
    }
    return peers;
  }

  /** Annonce répétée trop tôt, identique et sans événement : réponse depuis la mémoire, ou null s'il faut la traiter normalement. */
  private repeatAnswer(params: AnnounceParams) {
    if (params.event) return null;
    const member = this.members.get(params.passkey);
    const torrentId = this.torrentIds.get(params.infoHash);
    if (!member || !torrentId || Date.now() - member.at > REPEAT_MS) return null;
    const peer = this.store.get(torrentId, member.id, params.peerId);
    if (!peer) return null;
    const age = Date.now() - peer.lastAnnounceAt.getTime();
    if (age < 0 || age >= REPEAT_MS || peer.ip !== params.ip || peer.port !== params.port || peer.isSeeder !== (params.left === 0)) return null;
    this.tally(member, torrentId, params.userAgent, true);
    if (age < FLOOD_SECONDS * 1000 && !isStaffRole(member.role as any) && member.profileType !== 'BOT' && Date.now() - (this.floodNoted.get(member.id) ?? 0) > FLOOD_NOTE_EVERY_MS) {
      this.floodNoted.set(member.id, Date.now());
      void this.anticheat.noteFlood(member.id, torrentId, Math.round(age / 1000));
    }
    const { seeders, leechers } = this.store.countsOf(torrentId);
    return { interval: ANNOUNCE_INTERVAL, minInterval: 900, complete: seeders, incomplete: leechers, peers: this.otherPeers(torrentId, params.peerId, params.numwant) };
  }

  /**
   * Récompense de reseed : calcul commun (base + par Go + par jour resté mort, plafonnés) et crédit, une fois la
   * condition remplie (voir confirmReseedReward / confirmLongSeedPendingRewards). Silencieuse en cas d'erreur : ça
   * ne doit jamais faire échouer un announce.
   */
  private async payReseedReward(torrent: { id: string; name: string; size: bigint; diedAt: Date | null }, userId: string) {
    try {
      if (!torrent.diedAt) return;
      const points = reseedReward(torrent.size, torrent.diedAt);
      if (points <= 0) return;
      await this.prisma.$transaction([setSource(this.prisma, 'seed'), this.prisma.user.update({ where: { id: userId }, data: { bonusPoints: { increment: points } } })]);
      // Mémoire des réanimations (page « Réanimation » : héros du mois, torrents ressuscités récemment).
      await this.prisma.torrentRevival.create({ data: { torrentId: torrent.id, userId, points, deadDays: Math.round(((Date.now() - torrent.diedAt.getTime()) / 86400_000) * 10) / 10 } }).catch(() => {});
      await this.notifications.notify({
        userId,
        type: 'SYSTEM',
        title: 'Torrent ressuscité !',
        body: `Merci d'avoir remis « ${torrent.name} » en seed — ça a permis à quelqu'un de le télécharger : +${points} points bonus.`,
        link: `/torrents/${torrent.id}`,
      });
    } catch { /* un announce ne doit jamais échouer à cause de la récompense */ }
  }

  /**
   * Confirme (et crédite) une récompense de reseed en attente : un AUTRE membre vient de finir de télécharger ce
   * torrent, preuve que le reseed a vraiment servi à quelqu'un plutôt que d'être resté sans effet. `updateMany` avec
   * la valeur attendue de revivedByUserId dans le `where` sert de verrou optimiste : si deux téléchargements se
   * terminent presque en même temps, un seul des deux crédite (l'autre trouve `count: 0` et ne fait rien).
   */
  private async confirmReseedReward(torrent: { id: string; name: string; size: bigint; diedAt: Date | null }, revivedByUserId: string) {
    try {
      const cleared = await this.prisma.torrent.updateMany({
        where: { id: torrent.id, revivedByUserId },
        data: { revivedByUserId: null, revivedAt: null },
      });
      if (cleared.count === 0) return; // déjà traité (crédité ou expiré) entre-temps
      await this.payReseedReward(torrent, revivedByUserId);
    } catch { /* un announce ne doit jamais échouer à cause de la récompense */ }
  }

  /**
   * Appelé par EconomyService (cron) : confirme les récompenses en attente pour lesquelles personne d'autre n'a
   * encore fini de télécharger, mais où le releveur a tenu le seed assez longtemps tout seul (ECONOMY.hnrSeedHours,
   * le même seuil que pour le hit & run — une durée déjà considérée comme un engagement sérieux sur ce site) et
   * seed toujours activement au moment de la vérification.
   */
  async confirmLongSeedPendingRewards() {
    const cutoff = new Date(Date.now() - ECONOMY.hnrSeedHours * 3600_000);
    const pending = await this.prisma.torrent.findMany({
      where: { revivedByUserId: { not: null }, revivedAt: { lte: cutoff }, seeders: { gt: 0 } },
    });
    for (const t of pending) {
      if (!t.revivedByUserId) continue;
      const stillSeeding = await this.prisma.peer.findFirst({
        where: { torrentId: t.id, userId: t.revivedByUserId, isSeeder: true, lastAnnounceAt: { gte: new Date(Date.now() - 45 * 60_000) } },
      });
      if (!stillSeeding) continue; // pas confirmé cette fois — retentera plus tard, ou sera nettoyé s'il retombe à 0
      await this.confirmReseedReward(t, t.revivedByUserId);
    }
  }

  /**
   * Suivi du seed pour la règle « hit & run » : cumule le temps passé à seeder
   * un torrent complété, et le déclare « régularisé » dès que le temps requis ou
   * le ratio d'upload sur ce torrent est atteint.
   */
  private async trackSeeding(userId: string, torrent: { id: string; size: bigint }, uploadedThisSession: number) {
    const snatch = await this.prisma.snatch.findFirst({
      where: { userId, torrentId: torrent.id, satisfied: false },
      orderBy: { completedAt: 'desc' },
    });
    if (!snatch) return;

    const now = new Date();
    const since = snatch.lastSeedAt ?? snatch.completedAt;
    // Plafonné : un client qui reste silencieux ne doit pas cumuler du temps qu'il n'a pas seedé.
    const elapsed = Math.min(Math.max(0, Math.floor((now.getTime() - since.getTime()) / 1000)), ANNOUNCE_INTERVAL * 2);
    const seedSeconds = snatch.seedSeconds + elapsed;
    const ratioReached = Number(torrent.size) > 0 && uploadedThisSession / Number(torrent.size) >= ECONOMY.hnrRatio;
    const satisfied = seedSeconds >= ECONOMY.hnrSeedHours * 3600 || ratioReached;

    // Un hit & run réglé en reprenant le seed est clos : on garde l'historique (hnr reste vrai, avec la date) mais l'avertissement automatique est retiré.
    const resolvesHnr = satisfied && snatch.hnr && !snatch.satisfied;
    await this.prisma.snatch.update({ where: { id: snatch.id }, data: { seedSeconds, lastSeedAt: now, satisfied, ...(resolvesHnr ? { hnrResolvedAt: now } : {}) } });
    if (resolvesHnr) await dropHnrWarnings(this.prisma, userId, torrent.id).catch(() => undefined);
  }

  private unknownPasskeys = new Map<string, number>();
  private robotCache: { at: number; id: string | null } | null = null;
  /** Le robot « Seeduction » (compte qui publie et seede les torrents importés), distinct du compte « [compte supprimé] ». */
  private async robotId(): Promise<string | null> {
    if (this.robotCache && Date.now() - this.robotCache.at < 60_000) return this.robotCache.id;
    const row = await this.prisma.user.findFirst({ where: { profileType: 'BOT', id: { not: DELETED_USER_ID } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    this.robotCache = { at: Date.now(), id: row?.id ?? null };
    return this.robotCache.id;
  }

  async announce(raw: AnnounceParams) {
    const params: AnnounceParams = {
      ...raw,
      peerId: cleanText(raw.peerId, 200),
      ip: cleanText(raw.ip, 64).trim(),
      port: Number.isInteger(raw.port) && raw.port > 0 && raw.port < 65536 ? raw.port : 0,
      uploaded: cleanBytes(raw.uploaded),
      downloaded: cleanBytes(raw.downloaded),
      left: cleanBytes(raw.left),
    };
    if (!params.peerId) throw new ForbiddenException('Annonce incomplète (peer_id manquant)');
    const repeat = this.repeatAnswer(params);
    if (repeat) return repeat;

    if (this.unknownPasskeys.has(params.passkey) && Date.now() - (this.unknownPasskeys.get(params.passkey) as number) < 60_000) throw new ForbiddenException('Passkey invalide');
    let user = await this.prisma.user.findUnique({ where: { passkey: params.passkey } });
    // Avant un correctif, le robot pouvait être confondu avec le compte « [compte supprimé] » : des torrents ont été ajoutés dans qBittorrent avec SA passkey. Ces seeds sont ceux du robot :
    // on les compte pour le robot (la passkey du compte supprimé n'a jamais été donnée à personne d'autre, ce compte n'ayant aucune session).
    if (user?.id === DELETED_USER_ID) {
      const robot = await this.robotId();
      if (robot) user = await this.prisma.user.findUnique({ where: { id: robot } });
    }
    if (!user) {
      // Une passkey inventée ne coûte plus une lecture de la base à chaque requête : on s'en souvient une minute.
      if (this.unknownPasskeys.size > 5000) this.unknownPasskeys.clear();
      this.unknownPasskeys.set(params.passkey, Date.now());
      throw new ForbiddenException('Passkey invalide');
    }
    // Le robot d'import n'est jamais refusé : il seede les torrents du site.
    const robot = isRobot(user);
    if (!robot && user.status === 'BANNED') throw new ForbiddenException('Compte banni');
    if (isShutOut(user)) throw new ForbiddenException('Compte désactivé'); // le robot (désactivé pour la connexion) continue de seeder

    const torrent = await this.prisma.torrent.findUnique({ where: { infoHash: params.infoHash }, select: ANNOUNCE_TORRENT });
    if (!torrent) throw new NotFoundException('Torrent inconnu de ce tracker');

    // Freeleech : sur ce torrent, pour tout le site (événement), par jeton personnel sur ce torrent précis, ou par
    // freeleech de compte (cadeau de bienvenue, récompense...) qui couvre tous les torrents jusqu'à une date.
    const [globalFreeleech, personal] = await Promise.all([
      this.settings.freeleechUntil(),
      this.prisma.personalFreeleech.findUnique({ where: { userId_torrentId: { userId: user.id, torrentId: torrent.id } } }),
    ]);
    // Lecture du catalogue vidéo : le spectateur n'a pas de ratio à gérer (ni de ratio minimum ni de hit & run), seuls ceux qui seedent comptent. Le marqueur ne vaut que pour un compte qui a droit au catalogue.
    const vodFree = params.vod === true && vodPlays.recent(user.id, torrent.id) && (await vodDownloadIsFree(this.prisma, user, torrent.id));
    const isFree = torrent.freeleech || !!globalFreeleech || (!!personal && personal.expiresAt > new Date())
      || (!!user.freeleechUntil && user.freeleechUntil > new Date()) || vodFree;

    // Capturé avant toute écriture de cette requête (la création/mise à jour de Snatch plus bas mettrait sinon
    // toujours lastSeedAt à "maintenant", rendant ce test toujours vrai) : sert à décider, plus bas, si une
    // récompense de reseed doit être posée en attente quand ce torrent revient à la vie dans cet announce.
    const hadRecentSeedBeforeThisAnnounce = torrent.diedAt
      ? !!(await this.prisma.snatch.findFirst({
          where: {
            userId: user.id,
            torrentId: torrent.id,
            lastSeedAt: { gte: new Date(torrent.diedAt.getTime() - ECONOMY.reseedExclusionHours * 3600_000) },
          },
        }))
      : false;

    // Les membres de l'équipe ne sont pas comptabilisés : ni upload ni téléchargement ajoutés à leur compte, donc pas de ratio minimum ni de limite de hit & run pour eux.
    const staffExempt = isStaffRole(user.role);
    const isDownloading = params.left > 0;
    if (isDownloading && !isFree && !staffExempt && !robot) {
      // Enforcement ratio minimum : bloque le download (pas le seed) si ratio trop bas,
      // sauf pour les nouveaux membres qui n'ont pas encore téléchargé le volume de grâce.
      const graceBytes = BigInt(Math.round(ECONOMY.ratioGraceGb * 1e9));
      const pending = this.store.pendingCredit(user.id); // crédit pas encore écrit dans la base
      const up = user.uploaded + pending.up;
      const down = user.downloaded + pending.down;
      const ratio = down > 0n ? Number(up) / Number(down) : Infinity;
      if (down > graceBytes && ratio < user.minRatio) {
        throw new ForbiddenException(`Ratio insuffisant (${ratio.toFixed(2)} < ${user.minRatio})`);
      }
    }
    // Trop de « hit & run » non régularisés : plus de nouveaux téléchargements tant que ce n'est pas réglé.
    if (isDownloading && params.event === 'started' && !staffExempt && !vodFree && !robot) {
      // Un hit & run « en réparation » (le membre seede de nouveau ce torrent) ne compte pas dans la limite : il ne bloque plus ses téléchargements tant que le seed continue.
      const repairing = (await this.prisma.peer.findMany({ where: { userId: user.id, isSeeder: true, lastAnnounceAt: { gt: new Date(Date.now() - SEED_FRESH_MS) } }, select: { torrentId: true }, distinct: ['torrentId'] })).map((p) => p.torrentId);
      const unresolved = await this.prisma.snatch.count({ where: { userId: user.id, hnr: true, satisfied: false, ...(repairing.length ? { torrentId: { notIn: repairing } } : {}) } });
      if (unresolved >= ECONOMY.hnrLimit) {
        throw new ForbiddenException(`${unresolved} torrents complétés ont été abandonnés trop tôt : reprends leur seed (voir ton profil) pour débloquer les téléchargements`);
      }
    }

    await this.store.swarm(torrent.id);
    const multiplier = torrent.doubleUpload || (await this.settings.doubleUploadActive()) ? 2 : 1; // double upload du torrent, ou global (récompense du pot commun)

    // De la lecture de l'ancien état à l'écriture du nouveau, aucun « await » : deux annonces simultanées du même pair (IPv4 et IPv6) ne peuvent pas compter deux fois la même chose.
    const existingPeer: LivePeer | undefined = this.store.get(torrent.id, user.id, params.peerId);

    // Delta = nouvelles données envoyées depuis le dernier announce (anti-cheat :
    // on ne fait jamais confiance aveuglément à un delta négatif ou aberrant)
    const prevUp = existingPeer?.uploaded ?? 0n;
    const prevDown = existingPeer?.downloaded ?? 0n;
    let deltaUp = BigInt(params.uploaded) - prevUp;
    let deltaDown = BigInt(params.downloaded) - prevDown;
    if (deltaUp < 0n) deltaUp = 0n; // client redémarré / reset -> ignore le delta négatif
    if (deltaDown < 0n) deltaDown = 0n;
    // Ligne de pair absente alors que le client n'annonce pas « started » : la ligne a été purgée (45 min sans annonce : déploiement, mise en veille, réseau coupé) en pleine session.
    // Ses compteurs sont cumulatifs depuis le début de la session et ont déjà été comptés : on les adopte comme point de départ au lieu de tout recréditer une deuxième fois.
    if (!existingPeer && params.event !== 'started') { deltaUp = 0n; deltaDown = 0n; }
    // Un pair que le serveur ne connaît pas encore « démarre » : ses compteurs sont ceux d'une session qui commence, donc nuls. Ce qu'il prétend avoir déjà envoyé n'est pas crédité
    // (sinon un `started` avec un peer_id neuf et `uploaded=5000000000000` s'inscrivait tel quel, et se répétait à volonté).
    if (!existingPeer && params.event === 'started') { deltaUp = 0n; deltaDown = 0n; }

    const creditedUp = staffExempt ? 0n : deltaUp * BigInt(multiplier);
    const now = new Date();

    if (params.event === 'stopped') {
      if (existingPeer) this.store.remove(torrent.id, user.id, params.peerId);
    } else {
      this.store.set({
        torrentId: torrent.id,
        userId: user.id,
        peerId: params.peerId,
        ip: params.ip,
        port: params.port,
        uploaded: BigInt(params.uploaded),
        downloaded: BigInt(params.downloaded),
        left: BigInt(params.left),
        isSeeder: params.left === 0,
        lastEvent: EVENT_MAP[params.event ?? ''] ?? PeerEvent.NONE,
        userAgent: params.userAgent?.replace(/\u0000/g, '').slice(0, 120) ?? null,
        vod: vodFree,
        lastAnnounceAt: now,
        createdAt: existingPeer?.createdAt ?? now,
      });
    }

    // Seeduction TV : un début, une fin ou un téléchargement terminé s'écrit presque aussitôt, ses compteurs « en seed / en téléchargement » restent en direct.
    if (params.vod && params.event) this.store.flushSoon();

    // Crédite le user + garde une trace pour les snapshots de ratio (un téléchargement freeleech ne compte pas).
    const creditedDown = isFree || staffExempt ? 0n : deltaDown;
    if (deltaUp > 0n || deltaDown > 0n) this.store.credit(user.id, creditedUp, creditedDown, params.ip, now);

    const member: KnownMember = { id: user.id, username: user.username, role: user.role, profileType: user.profileType, at: Date.now() };
    this.members.set(params.passkey, member);
    this.torrentIds.set(params.infoHash, torrent.id);
    this.tally(member, torrent.id, params.userAgent, false);

    // Anti-triche : examine ce que le client déclare (sans attendre, sans jamais faire échouer l'announce).
    if (!staffExempt) void this.anticheat.onAnnounce({
      userId: user.id, role: user.role, profileType: user.profileType, torrentId: torrent.id, size: Number(torrent.size), peerId: params.peerId,
      ctx: { free: isFree, doubleUp: multiplier === 2, ownTorrent: torrent.uploaderId === user.id, hotTorrent: Date.now() - torrent.createdAt.getTime() < 3 * 86_400_000 }, userAgent: params.userAgent, event: params.event, viaStream: params.viaStream,
      ip: params.ip, uploaded: params.uploaded, downloaded: params.downloaded, left: params.left,
      prev: existingPeer ? { uploaded: Number(existingPeer.uploaded), downloaded: Number(existingPeer.downloaded), left: Number(existingPeer.left), lastAnnounceAt: existingPeer.lastAnnounceAt } : null,
    });

    if (params.event === 'completed') {
      // Le lecteur Seeduction est un vrai client BitTorrent qui continue de seeder après coup : un téléchargement
      // complété via le lecteur crée une obligation de seed normale, exactement comme n'importe quel client.
      // Une lecture du catalogue vidéo n'engage à rien (pas d'obligation de partage) : aucune ligne de téléchargement complété n'est créée pour le spectateur.
      if (!vodFree) await this.prisma.snatch.create({ data: { torrentId: torrent.id, userId: user.id, lastSeedAt: new Date(), startedAt: existingPeer?.createdAt ?? null } });
      await this.prisma.torrent.update({
        where: { id: torrent.id },
        data: { completedCount: { increment: 1 }, ...(params.viaStream ? { streamCompletedCount: { increment: 1 } } : {}) },
      });
      // Un AUTRE membre vient de finir de télécharger ce torrent : si une récompense de reseed était en attente sur
      // lui (posée plus bas quand il est revenu à la vie), c'est la preuve que ça a vraiment servi — on la confirme.
      if (torrent.revivedByUserId && torrent.revivedByUserId !== user.id) {
        this.confirmReseedReward(torrent, torrent.revivedByUserId);
      }
    }

    if (params.left === 0) await this.trackSeeding(user.id, torrent, params.uploaded);

    // Seeders / leechers du torrent, comptés en mémoire
    const { seeders, leechers } = this.store.countsOf(torrent.id);
    const wasDead = torrent.status === 'DEAD';
    const revives = wasDead && seeders > 0;
    // Une récompense de reseed n'est posée que si ce membre ne seedait pas déjà avant la mort (voir plus haut) ;
    // `diedAt` reste renseigné tant qu'elle est en attente (confirmReseedReward / EconomyService en ont besoin pour
    // calculer le montant), et n'est remis à null que quand elle est tranchée (confirmée, payée, ou abandonnée).
    const marksPending = revives && !hadRecentSeedBeforeThisAnnounce;
    // Un changement d'état (torrent qui meurt, revient ou ressuscite) est écrit tout de suite ; un simple changement de compte part avec le prochain lot.
    const transition = revives || (seeders > 0) !== (torrent.seeders > 0) || (seeders > 0 && !!torrent.zeroSeedersSince);
    if (transition) {
      this.store.dropCounts(torrent.id);
      await this.prisma.torrent.update({
        where: { id: torrent.id },
        data: {
          seeders, leechers,
          // Un torrent marqué « mort » revient dès qu'il a de nouveau un seeder.
          ...(revives ? { status: 'APPROVED' as const } : {}),
          ...(marksPending ? { revivedByUserId: user.id, revivedAt: new Date() } : {}),
          ...(revives && !marksPending ? { diedAt: null } : {}), // relancé par celui qui l'a laissé mourir : rien à attendre
          // Suivi du délai de grâce avant DEAD (voir EconomyService.markDeadTorrents) : démarre dès que ça tombe à 0,
          // se réinitialise dès qu'un seeder revient. Si une récompense était en attente et que ça retombe à 0 avant
          // d'avoir été confirmée, le releveur a abandonné trop tôt : rien à payer, on efface l'attente.
          ...(seeders === 0 && torrent.seeders > 0 ? { zeroSeedersSince: new Date(), revivedByUserId: null, revivedAt: null, diedAt: null } : {}),
          ...(seeders > 0 ? { zeroSeedersSince: null } : {}),
        },
      });
    } else if (seeders !== torrent.seeders || leechers !== torrent.leechers || Date.now() - torrent.updatedAt.getTime() >= TOUCH_EVERY_MS) {
      this.store.setCounts(torrent.id, { seeders, leechers });
    }

    return {
      interval: ANNOUNCE_INTERVAL,
      minInterval: 900,
      complete: seeders,
      incomplete: leechers,
      peers: this.otherPeers(torrent.id, params.peerId, params.numwant),
    };
  }

  async scrape(infoHashes: string[]) {
    const torrents = await this.prisma.torrent.findMany({
      where: { infoHash: { in: infoHashes } },
      select: { infoHash: true, seeders: true, leechers: true, completedCount: true },
    });
    return torrents;
  }
}
