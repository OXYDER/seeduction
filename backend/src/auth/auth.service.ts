import { Injectable, UnauthorizedException, BadRequestException, ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import { isStaffRole, staff2faRequired } from '../common/utils/staff-2fa';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as speakeasy from 'speakeasy';
import * as QRCode from 'qrcode';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BadgesService } from '../badges/badges.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { EmailVerificationService, maskEmail } from './email-verification.service';
import { CLASS_LABELS, ECONOMY, INVITE_QUOTA, SITE } from '../common/utils/economy';
import { passwordProblem } from '../common/utils/password-policy';
import { forgetIdentity } from '../common/utils/session-identity';
import { SettingsService } from '../settings/settings.service';
import { FOUNDER } from '../common/utils/founders';
import { DEFAULT_OPEN_REGISTRATION, normalizeOpenRegistration, OPEN_REGISTRATION_KEY, type OpenRegistration } from '../common/utils/open-registration';
import { AttemptLimiter } from '../common/utils/attempt-limiter';
import { forcedReset, forgotPassword as forgotPasswordMail, newAddress } from '../common/utils/email-templates';
import { createMailLink } from '../common/utils/mail-links';
import { fmtDateTime, reachable } from '../common/utils/mail-format';
import { describeLogin } from '../common/utils/login-device';
import { inactivityLoginMessage } from '../common/utils/reactivation';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Empreinte d'un mot de passe jamais utilisé, comparée quand le compte demandé n'existe pas. */
const NO_ACCOUNT_HASH = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);

@Injectable()
export class AuthService {
  private accountLimiter = new AttemptLimiter(8, 15 * 60_000);
  private ipLimiter = new AttemptLimiter(40, 15 * 60_000);
  /** Codes d'invitation refusés à l'inscription : 10 par adresse IP et par 15 minutes. */
  private registerLimiter = new AttemptLimiter(10, 15 * 60_000);
  /** Codes 2FA déjà utilisés (compte:code -> instant) : un code ne sert pas deux fois. */
  private usedTotp = new Map<string, number>();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private notifications: NotificationsService,
    private badges: BadgesService,
    private audit: AuditService,
    private mail: MailService,
    private verification: EmailVerificationService,
    private settings: SettingsService,
  ) {}

  private assertPassword(password: string, who: { username?: string | null; email?: string | null } = {}) {
    const problem = passwordProblem(password, who);
    if (problem) throw new BadRequestException(problem);
  }

  /**
   * Un pseudo ne se réutilise jamais, même celui d'un compte supprimé (la casse ne change rien).
   * À n'appeler qu'après avoir vérifié le droit de s'inscrire : sinon n'importe qui peut tester quels pseudos existent.
   */
  private async assertUsernameFree(username: string) {
    const name = String(username ?? '').trim();
    if (name && (await this.prisma.user.findFirst({ where: { username: { equals: name, mode: 'insensitive' } }, select: { id: true } }))) {
      throw new BadRequestException("Ce nom d'utilisateur est déjà pris (ou réservé : le pseudo d'un compte supprimé ne se réutilise pas)");
    }
  }

  /**
   * Inscription : nécessite un code d'invitation valide et non utilisé —
   * SAUF pour le tout premier compte du tracker (base vide), qui devient
   * automatiquement ADMIN sans invitation, pour amorcer le premier accès,
   * et quand l'administration a ouvert les inscriptions sans code (voir openRegistration).
   */
  async register(inviteCode: string, username: string, email: string, password: string, ip: string | null = null) {
    email = String(email ?? '').trim();
    username = String(username ?? '');
    this.assertPassword(password, { username, email });
    // Courriel : une seule adresse (une virgule ferait partir les courriels du site vers deux destinataires), de longueur raisonnable.
    if (email.length > 254 || !/^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(email)) throw new BadRequestException('Courriel invalide');
    // Pseudo : 3 à 32 caractères (lettres, chiffres, point, tiret, soulignement) : pas d'espaces, de caractères invisibles ni de texte démesuré.
    if (!/^[\p{L}\p{N}._-]{3,32}$/u.test(username.trim()) && !username.includes('·')) throw new BadRequestException('Pseudo invalide (3 à 32 caractères : lettres, chiffres, . _ -)');
    username = username.trim();
    if (ip) this.registerLimiter.assertAllowed(ip);
    // « · » sépare le nom d'un profil famille du pseudo de son compte : un pseudo ordinaire ne peut pas le contenir.
    if (String(username ?? '').includes('·')) throw new BadRequestException("Le caractère « · » n'est pas autorisé dans un pseudo");
    const isFirstUser = (await this.prisma.user.count()) === 0;
    // Le hachage du mot de passe est coûteux (c'est voulu) : il n'est fait qu'une fois le code d'invitation vérifié, pour qu'on ne puisse pas saturer le serveur avec de faux codes.
    let hashed: Promise<string> | null = null;
    const hashPassword = () => (hashed ??= bcrypt.hash(password, 12));
    // Cadeau de bienvenue : un peu d'upload de départ (pour ne pas commencer à 0/∞) et un freeleech personnel
    // temporaire, pour découvrir le site sans se soucier du ratio dès les premiers téléchargements.
    const welcomeGift = {
      uploaded: BigInt(Math.round(ECONOMY.welcomeUploadGb * 1e9)),
      freeleechUntil: new Date(Date.now() + ECONOMY.welcomeFreeleechDays * 86400_000),
    };

    if (isFirstUser) {
      const created = await this.prisma.user.create({
        data: { username, email, passwordHash: await hashPassword(), role: 'ADMIN', ...welcomeGift },
      });
      return { id: created.id, username: created.username, passkey: created.passkey };
    }

    const typed = (inviteCode ?? '').trim();
    // Inscriptions ouvertes (Admin > Invitations) : sans code, on passe par les limites de l'inscription libre ; avec un code, le code est vérifié comme d'habitude.
    if (!typed) {
      const open = await this.openRegistration();
      if (open.enabled) {
        await this.assertUsernameFree(username);
        return this.registerOpen(open, username, email, await hashPassword(), welcomeGift, ip);
      }
    }
    const invite = (await this.prisma.inviteCode.findUnique({ where: { code: typed } }))
      ?? (typed ? await this.prisma.inviteCode.findUnique({ where: { code: typed.toUpperCase() } }) : null); // les codes de l'administration sont en majuscules
    // Un code refusé compte contre l'adresse IP (10 par 15 minutes) : on ne peut pas deviner les codes de l'administration, ni distinguer « inconnu », « utilisé » et « expiré ».
    const refused = () => { if (ip) this.registerLimiter.fail(ip); return new BadRequestException("Code d'invitation invalide, expiré ou déjà utilisé"); };
    if (!invite || invite.used || invite.disabled || invite.useCount >= invite.maxUses) throw refused();
    if (invite.startsAt && invite.startsAt > new Date()) throw refused();
    if (invite.expiresAt && invite.expiresAt < new Date()) throw refused();
    if (invite.perIpOnce) {
      if (!ip) throw new BadRequestException("Impossible de vérifier ton adresse IP : ce code est limité à une inscription par connexion");
      if (await this.prisma.inviteUse.findFirst({ where: { inviteId: invite.id, ipKey: ip }, select: { id: true } })) {
        throw new BadRequestException('Ce code a déjà servi à créer un compte depuis cette connexion (une inscription par adresse IP)');
      }
    }

    await this.assertUsernameFree(username);
    const passwordHash = await hashPassword();

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        // Réservation atomique d'une place : deux inscriptions simultanées ne peuvent pas dépasser le maximum.
        const claimed = await tx.inviteCode.updateMany({
          where: { id: invite.id, used: false, disabled: false, useCount: { lt: invite.maxUses } },
          data: { useCount: { increment: 1 } },
        });
        if (claimed.count === 0) throw new BadRequestException('Code d\'invitation invalide ou déjà utilisé');
        const created = await tx.user.create({
          data: {
            username,
            email,
            passwordHash,
            invitedById: invite.createdById,
            minRatio: SITE.defaultMinRatio,
            // Courriel à confirmer (code à 6 chiffres ou lien) avant de pouvoir se connecter, si l'envoi de courriels est configuré.
            ...(this.verification.required ? { status: 'PENDING_EMAIL' as const } : {}),
            ...welcomeGift,
          },
        });
        await tx.inviteUse.create({ data: { inviteId: invite.id, userId: created.id, ip, ipKey: invite.perIpOnce ? ip : null } });
        if (invite.useCount + 1 >= invite.maxUses) await tx.inviteCode.update({ where: { id: invite.id }, data: { used: true, usedByEmail: email } });
        else await tx.inviteCode.update({ where: { id: invite.id }, data: { usedByEmail: email } });
        return created;
      });
    } catch (err: any) {
      // Deux inscriptions depuis la même IP au même instant : la contrainte d'unicité refuse la seconde.
      if (err?.code === 'P2002' && String(err?.meta?.target ?? '').includes('username')) throw new BadRequestException("Ce nom d'utilisateur est déjà pris");
      if (err?.code === 'P2002' && String(err?.meta?.target ?? '').includes('email')) throw new BadRequestException('Ce courriel est déjà utilisé');
      if (err?.code === 'P2002' && String(err?.meta?.target ?? '').includes('ipKey')) {
        throw new BadRequestException('Ce code a déjà servi à créer un compte depuis cette connexion (une inscription par adresse IP)');
      }
      throw err;
    }

    if (user.status === 'PENDING_EMAIL') {
      // Les notifications de bienvenue et d'invitation attendent la confirmation du courriel (voir activate).
      const challengeId = await this.verification.issue(user, 'SIGNUP', user.email);
      await this.audit.log(user.id, 'SIGNUP_VERIFICATION_SENT', undefined, ip);
      return { id: user.id, username: user.username, pendingVerification: true, challengeId, email: maskEmail(user.email) };
    }
    await this.welcome(user, invite);
    return { id: user.id, username: user.username, passkey: user.passkey };
  }

  /** Les réglages des inscriptions ouvertes sans code (fermées tant que l'administration ne les a pas ouvertes). */
  async openRegistration(): Promise<OpenRegistration> {
    return normalizeOpenRegistration(await this.settings.get(OPEN_REGISTRATION_KEY), DEFAULT_OPEN_REGISTRATION);
  }

  /** Administration : les réglages, le nombre d'inscriptions libres des dernières 24 h et si la confirmation du courriel est active. */
  async openRegistrationAdmin() {
    const open = await this.openRegistration();
    const today = await this.prisma.activityLog.count({ where: { action: 'SIGNUP_OPEN', createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    return { ...open, today, emailConfirmation: this.verification.required };
  }

  async setOpenRegistration(adminId: string, body: unknown, ip?: string | null) {
    const next = normalizeOpenRegistration(body, await this.openRegistration());
    await this.settings.set(OPEN_REGISTRATION_KEY, next);
    await this.audit.log(adminId, 'OPEN_REGISTRATION_SET', { ...next }, ip);
    return this.openRegistrationAdmin();
  }

  /** Inscription libre, sans code : mêmes règles qu'une inscription invitée (courriel à confirmer si l'envoi est configuré), plus des limites par IP et par jour. */
  private async registerOpen(open: OpenRegistration, username: string, email: string, passwordHash: string, gift: { uploaded: bigint; freeleechUntil: Date }, ip: string | null) {
    const since = new Date(Date.now() - 86_400_000);
    if (open.perIpPerDay > 0) {
      if (!ip) throw new BadRequestException("Impossible de vérifier ton adresse IP : réessaie, ou demande un code d'invitation");
      if ((await this.prisma.activityLog.count({ where: { action: 'SIGNUP_OPEN', ip, createdAt: { gt: since } } })) >= open.perIpPerDay) {
        throw new BadRequestException("Trop d'inscriptions depuis cette connexion aujourd'hui : réessaie demain, ou utilise un code d'invitation");
      }
    }
    if (open.maxPerDay > 0 && (await this.prisma.activityLog.count({ where: { action: 'SIGNUP_OPEN', createdAt: { gt: since } } })) >= open.maxPerDay) {
      throw new BadRequestException("Les inscriptions libres du jour sont complètes : réessaie demain, ou utilise un code d'invitation");
    }
    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          username, email, passwordHash, minRatio: SITE.defaultMinRatio,
          ...(this.verification.required ? { status: 'PENDING_EMAIL' as const } : {}),
          ...gift,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002' && String(err?.meta?.target ?? '').includes('username')) throw new BadRequestException("Ce nom d'utilisateur est déjà pris");
      if (err?.code === 'P2002' && String(err?.meta?.target ?? '').includes('email')) throw new BadRequestException('Ce courriel est déjà utilisé');
      throw err;
    }
    await this.audit.log(user.id, 'SIGNUP_OPEN', { username: user.username }, ip);
    if (user.status === 'PENDING_EMAIL') {
      const challengeId = await this.verification.issue(user, 'SIGNUP', user.email);
      await this.audit.log(user.id, 'SIGNUP_VERIFICATION_SENT', undefined, ip);
      return { id: user.id, username: user.username, pendingVerification: true, challengeId, email: maskEmail(user.email) };
    }
    await this.notifications.notify({
      userId: user.id, type: 'SYSTEM', title: `Bienvenue sur Seeduction, ${user.username} !`,
      body: `Cadeau de bienvenue : ${ECONOMY.welcomeUploadGb} Go d'upload offerts et ${ECONOMY.welcomeFreeleechDays} jours de freeleech personnel.`, link: '/profile',
    });
    return { id: user.id, username: user.username, passkey: user.passkey };
  }

  /** Notifications d'arrivée (invitant + nouveau membre) et badges : au moment où le compte devient réellement actif. */
  private async welcome(user: { id: string; username: string }, invite: { createdById: string; generic: boolean; maxUses: number }) {
    if (!invite.generic || invite.maxUses <= 10) await this.notifications.notify({
      userId: invite.createdById,
      type: 'INVITE_USED',
      title: `${user.username} a rejoint le tracker`,
      body: 'Ton invitation a été utilisée',
      link: `/users/${user.id}`,
    });
    await this.notifications.notify({
      userId: user.id,
      type: 'SYSTEM',
      title: `Bienvenue sur Seeduction, ${user.username} !`,
      body: `Cadeau de bienvenue : ${ECONOMY.welcomeUploadGb} Go d'upload offerts et ${ECONOMY.welcomeFreeleechDays} jours de freeleech personnel (tes téléchargements ne compteront pas dans ton ratio pendant cette période). Bonne découverte !`,
      link: '/profile',
    });
    await this.badges.checkAndAward(invite.createdById);
  }

  /** Active un compte en attente de confirmation (courriel confirmé, ou validation manuelle par le staff). */
  async activate(userId: string) {
    const claimed = await this.prisma.user.updateMany({ where: { id: userId, status: 'PENDING_EMAIL' }, data: { status: 'ACTIVE' } });
    if (claimed.count === 0) return false;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, invitedById: true } });
    if (user?.invitedById) {
      const invite = await this.prisma.inviteCode.findFirst({ where: { uses: { some: { userId } } }, select: { createdById: true, generic: true, maxUses: true } });
      await this.welcome(user, invite ?? { createdById: user.invitedById, generic: false, maxUses: 1 });
    } else if (user) {
      await this.notifications.notify({ userId: user.id, type: 'SYSTEM', title: `Bienvenue sur Seeduction, ${user.username} !`, body: 'Ton compte est actif.', link: '/profile' });
    }
    return true;
  }

  async validateUser(usernameOrEmail: string, password: string) {
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ username: usernameOrEmail }, { email: usernameOrEmail }] },
    });
    if (!user || user.parentId) { // un profil famille n'a pas de mot de passe : on entre par son compte
      await bcrypt.compare(password, NO_ACCOUNT_HASH); // même durée de réponse qu'avec un vrai compte
      throw new UnauthorizedException('Identifiants invalides');
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Identifiants invalides');
    if (user.status === 'BANNED') throw new UnauthorizedException('Compte banni');
    return user;
  }

  /** Vérifie un code d'appli 2FA, ou à défaut un code de secours (qui est alors consommé). */
  private async verifySecondFactor(user: { id: string; twoFactorSecret: string | null; twoFactorRecovery: string[] }, token: string): Promise<boolean> {
    const clean = token.replace(/\s/g, '');
    if (user.twoFactorSecret && /^\d{6}$/.test(clean)) {
      if (speakeasy.totp.verify({ secret: user.twoFactorSecret, encoding: 'base32', token: clean, window: 1 })) {
        // Un code à usage unique ne sert qu'une fois : le même code, rejoué dans sa minute, est refusé.
        const used = `${user.id}:${clean}`;
        const now = Date.now();
        if ((this.usedTotp.get(used) ?? 0) > now - 120_000) return false;
        if (this.usedTotp.size > 2000) for (const [k, at] of this.usedTotp) if (now - at > 120_000) this.usedTotp.delete(k);
        this.usedTotp.set(used, now);
        return true;
      }
    }
    const hash = sha256(clean.toLowerCase());
    if (user.twoFactorRecovery.includes(hash)) {
      // Consommé de façon atomique : deux connexions simultanées avec le même code de secours ne passent pas toutes les deux.
      const done = await this.prisma.user.updateMany({ where: { id: user.id, twoFactorRecovery: { has: hash } }, data: { twoFactorRecovery: user.twoFactorRecovery.filter((h) => h !== hash) } });
      return done.count === 1;
    }
    return false;
  }

  async login(usernameOrEmail: string, password: string, totpToken?: string, ip?: string | null, client?: { userAgent?: string; device?: string }): Promise<any> {
    const accountKey = `u:${String(usernameOrEmail).toLowerCase()}`;
    const ipKey = `ip:${ip ?? 'unknown'}`;
    this.accountLimiter.assertAllowed(accountKey);
    this.ipLimiter.assertAllowed(ipKey);

    // L'essai est compté AVANT la vérification (qui prend du temps) : mille essais lancés en même temps ne passent pas tous la limite. Il est annulé si le mot de passe est bon.
    this.accountLimiter.fail(accountKey);
    this.ipLimiter.fail(ipKey);
    let user;
    try {
      user = await this.validateUser(usernameOrEmail, password);
    } catch (err) {
      await this.audit.log(null, 'LOGIN_FAILED', { username: String(usernameOrEmail).slice(0, 64) }, ip);
      throw err;
    }
    this.accountLimiter.unfail(accountKey);
    this.ipLimiter.unfail(ipKey);

    if (user.mustResetPassword) {
      // Un seul courriel : tant que le lien reçu est valable (24 h), on n'en renvoie pas ; il n'y a jamais d'envoi automatique, seulement quand le membre essaie de se connecter et que son lien a expiré.
      const pending = await this.prisma.passwordReset.findFirst({ where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } });
      if (!pending) await this.sendResetMail(user, 24, ip, true).catch(() => undefined);
      throw new ForbiddenException(pending
        ? "Ton mot de passe doit être réinitialisé avant de pouvoir te reconnecter. Un courriel contenant le lien t'a déjà été envoyé : regarde ta boîte de réception (et tes courriels indésirables)."
        : "Ton mot de passe doit être réinitialisé avant de pouvoir te reconnecter. Un courriel contenant le lien de réinitialisation vient de t'être envoyé.");
    }

    if (user.twoFactorEnabled) {
      if (!totpToken) throw new UnauthorizedException('Code 2FA requis');
      this.accountLimiter.fail(accountKey); // compté d'avance, comme le mot de passe
      this.ipLimiter.fail(ipKey);
      if (!(await this.verifySecondFactor(user, totpToken))) {
        await this.audit.log(user.id, 'LOGIN_FAILED', { username: user.username, reason: '2FA' }, ip);
        throw new UnauthorizedException('Code 2FA invalide');
      }
      this.accountLimiter.unfail(accountKey);
      this.ipLimiter.unfail(ipKey);
    }

    if (user.status === 'PENDING_EMAIL') {
      // Mot de passe juste mais courriel jamais confirmé : on (re)envoie un code et on ouvre l'écran de confirmation.
      this.accountLimiter.reset(accountKey);
      if (!this.verification.required) { await this.activate(user.id); return this.login(usernameOrEmail, password, totpToken, ip, client); }
      const challengeId = await this.verification.issue(user, 'SIGNUP', user.email);
      return { needsVerification: true, challengeId, email: maskEmail(user.email) };
    }
    this.accountLimiter.reset(accountKey);
    if (user.status === 'DISABLED') {
      // Désactivé (pour inactivité ou par l'équipe) : aucune session n'est ouverte.
      throw new ForbiddenException((await inactivityLoginMessage(this.prisma, this.mail, user)) ?? 'Compte indisponible');
    }
    await this.alertNewIp(user, ip, client).catch(() => undefined);
    await this.audit.log(user.id, 'LOGIN', { username: user.username }, ip);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date(), lastVisitAt: new Date(), lastIp: ip ?? undefined } });

    // Compte famille : le mot de passe ne donne qu'un jeton de quelques minutes, qui sert à choisir un profil et saisir son PIN.
    if (user.familyEnabled) {
      return {
        needsProfile: true,
        accessToken: this.jwt.sign({ sub: user.id, username: user.username, role: user.role, scope: 'account' }, { expiresIn: '10m' }),
        user: { id: user.id, username: user.username, role: user.role, passkey: '' },
      };
    }

    const payload = { sub: user.id, username: user.username, role: user.role };
    return {
      accessToken: this.jwt.sign(payload),
      user: { id: user.id, username: user.username, role: user.role, passkey: user.passkey },
    };
  }

  /** Au plus un courriel par semaine (la notification du site, elle, est envoyée à chaque nouvelle adresse). */
  private async mailNewAddress(user: { id: string; username: string; email: string }, ip: string, app: string, device: string) {
    if (!this.mail.enabled || !reachable(user.email)) return;
    const row = await this.prisma.memberMail.findUnique({ where: { userId: user.id }, select: { ipMailAt: true } });
    if (row?.ipMailAt && Date.now() - row.ipMailAt.getTime() < 7 * 86_400_000) return;
    const site = this.mail.siteUrl();
    const contactUrl = await createMailLink(this.prisma, { userId: user.id, purpose: 'CONTACT', email: user.email }, site);
    const m = newAddress({ name: user.username, ip, app, device, when: fmtDateTime(new Date()), url: `${site}/profile?tab=security`, contactUrl });
    if (await this.mail.send(user.email, m.subject, m.text, m.html)) await this.prisma.memberMail.upsert({ where: { userId: user.id }, create: { userId: user.id, ipMailAt: new Date() }, update: { ipMailAt: new Date() } });
  }

  /**
   * Prévient le membre quand son compte est ouvert depuis une adresse qu'il n'avait jamais utilisée (sa première connexion ne déclenche rien). Une notification qu'il ne peut pas désactiver :
   * c'est ce qui lui permet de repérer un accès qui n'est pas le sien.
   */
  private async alertNewIp(user: { id: string; username: string; email: string }, ip?: string | null, client?: { userAgent?: string; device?: string }) {
    if (!ip) return;
    const [known, any] = await Promise.all([
      this.prisma.activityLog.findFirst({ where: { userId: user.id, action: 'LOGIN', ip }, select: { id: true } }),
      this.prisma.activityLog.findFirst({ where: { userId: user.id, action: 'LOGIN' }, select: { id: true } }),
    ]);
    if (known || !any) return;
    const { app, device } = describeLogin(client?.userAgent, client?.device);
    void this.mailNewAddress(user, ip, app, device).catch(() => undefined);
    await this.notifications.notify({
      userId: user.id, type: 'SYSTEM', category: 'system', groupKey: 'new-ip',
      title: '🔐 Connexion depuis une nouvelle adresse',
      body: `Ton compte vient d'être ouvert depuis l'adresse ${ip} (${device}, ${app}). Si ce n'était pas toi, change ton mot de passe et utilise « Se déconnecter partout » dans Profil > Sécurité.`,
      link: '/profile',
    });
  }

  /** Ferme toutes les sessions ouvertes du compte (y compris celle-ci) : il faut se reconnecter partout. */
  async logoutAll(userId: string, ip?: string | null) {
    await this.prisma.user.update({ where: { id: userId }, data: { sessionsValidAfter: new Date() } });
    // « Se déconnecter partout » sert à reprendre la main après une intrusion : les clés API (qui ne dépendent pas de la session) sont révoquées aussi.
    await this.prisma.apiKey.updateMany({ where: { userId, revoked: false }, data: { revoked: true } });
    forgetIdentity(userId);
    await this.audit.log(userId, 'LOGOUT_ALL', undefined, ip);
    return { ok: true };
  }

  // ------------------------------------------------------------------ 2FA

  /** Étape 1 : génère un secret (pas encore actif) et son QR code. */
  async setup2FA(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.twoFactorEnabled) throw new BadRequestException('La double authentification est déjà activée');
    const secret = speakeasy.generateSecret({ name: `Seeduction (${user.username})`, length: 20 });
    await this.prisma.user.update({ where: { id: userId }, data: { twoFactorSecret: secret.base32 } });
    return {
      base32: secret.base32,
      otpauthUrl: secret.otpauth_url,
      qrCode: await QRCode.toDataURL(secret.otpauth_url!, { margin: 1, width: 220 }),
    };
  }

  /** Étape 2 : vérifie un premier code de l'appli, active la 2FA et remet des codes de secours (affichés une seule fois). */
  async confirm2FA(userId: string, token: string, ip?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.twoFactorSecret) throw new BadRequestException("Commence par générer un QR code");
    if (user.twoFactorEnabled) throw new BadRequestException('La double authentification est déjà activée');
    const ok = speakeasy.totp.verify({ secret: user.twoFactorSecret, encoding: 'base32', token: String(token).replace(/\s/g, ''), window: 1 });
    if (!ok) throw new BadRequestException('Code incorrect : vérifie l\'heure de ton téléphone et réessaie');

    const codes = Array.from({ length: 8 }, () => `${randomBytes(2).toString('hex')}-${randomBytes(2).toString('hex')}`);
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: true, twoFactorRecovery: codes.map((c) => sha256(c)) },
    });
    await this.audit.log(userId, 'TWO_FACTOR_ENABLED', undefined, ip);
    return { recoveryCodes: codes };
  }

  async disable2FA(userId: string, password: string, token: string, ip?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.twoFactorEnabled) throw new BadRequestException("La double authentification n'est pas activée");
    if (isStaffRole(user.role) && (await staff2faRequired(this.prisma))) throw new BadRequestException("La double authentification est obligatoire pour l'équipe : tu ne peux pas la désactiver.");
    if (!(await bcrypt.compare(password ?? '', user.passwordHash))) throw new UnauthorizedException('Mot de passe incorrect');
    if (!(await this.verifySecondFactor(user, token ?? ''))) throw new UnauthorizedException('Code 2FA invalide');
    await this.prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorRecovery: [] } });
    await this.audit.log(userId, 'TWO_FACTOR_DISABLED', undefined, ip);
    return { disabled: true };
  }

  async twoFactorStatus(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorRecovery: true } });
    return { enabled: !!user?.twoFactorEnabled, recoveryLeft: user?.twoFactorRecovery.length ?? 0 };
  }

  // ------------------------------------------------------------------ mot de passe

  /** Vérifie le mot de passe actuel et, si la 2FA est active, le code 2FA : exigé avant tout changement sensible. */
  private async assertSensitiveChange(user: { id: string; passwordHash: string; twoFactorEnabled: boolean; twoFactorSecret: string | null; twoFactorRecovery: string[] }, current: string, totpToken: string | undefined, ip?: string | null) {
    const key = `sens:${user.id}`;
    this.accountLimiter.assertAllowed(key);
    if (!(await bcrypt.compare(current ?? '', user.passwordHash))) {
      this.accountLimiter.fail(key);
      await this.audit.log(user.id, 'SENSITIVE_CHANGE_DENIED', { reason: 'password' }, ip);
      throw new UnauthorizedException('Mot de passe actuel incorrect');
    }
    if (user.twoFactorEnabled && !(await this.verifySecondFactor(user, String(totpToken ?? '')))) {
      this.accountLimiter.fail(key);
      await this.audit.log(user.id, 'SENSITIVE_CHANGE_DENIED', { reason: '2FA' }, ip);
      throw new UnauthorizedException('Code 2FA requis ou invalide');
    }
    this.accountLimiter.reset(key);
  }

  /** Ré-authentification d'un membre du staff avant une action destructrice : son mot de passe (+ code 2FA s'il l'a activée). */
  async assertStaffReauth(userId: string, password: string, totpToken?: string, ip?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    await this.assertSensitiveChange(user, password, totpToken, ip);
  }

  /**
   * Changement de mot de passe : mot de passe actuel (+ code 2FA si activée), puis confirmation par un code à 6 chiffres / un lien
   * envoyé à l'adresse du compte — le nouveau mot de passe n'est appliqué qu'à ce moment-là.
   */
  async changePassword(userId: string, current: string, next: string, totpToken?: string, ip?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    this.assertPassword(next, user);
    await this.assertSensitiveChange(user, current, totpToken, ip);
    const passwordHash = await bcrypt.hash(next, 12);
    if (!this.verification.required) {
      await this.prisma.user.update({ where: { id: userId }, data: { passwordHash, sessionsValidAfter: new Date() } });
      await this.audit.log(userId, 'PASSWORD_CHANGE', undefined, ip);
      return { changed: true };
    }
    const challengeId = await this.verification.issue(user, 'PASSWORD_CHANGE', user.email, { passwordHash });
    await this.audit.log(userId, 'PASSWORD_CHANGE_REQUESTED', undefined, ip);
    return { verificationRequired: true, challengeId, email: maskEmail(user.email) };
  }

  /** Changement de courriel : mêmes garde-fous ; le code part vers la NOUVELLE adresse, et l'ancienne reçoit une alerte une fois fait. */
  async changeEmail(userId: string, current: string, newEmail: string, totpToken?: string, ip?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    const email = String(newEmail ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Courriel invalide');
    if (email.toLowerCase() === user.email.toLowerCase()) throw new BadRequestException("C'est déjà ton adresse actuelle");
    await this.assertSensitiveChange(user, current, totpToken, ip);
    if (await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, id: { not: userId } }, select: { id: true } })) {
      throw new BadRequestException('Ce courriel est déjà utilisé');
    }
    if (!this.verification.required) {
      await this.prisma.user.update({ where: { id: userId }, data: { email } });
      await this.audit.log(userId, 'EMAIL_CHANGE', { from: user.email, to: email }, ip);
      return { changed: true, email };
    }
    const challengeId = await this.verification.issue(user, 'EMAIL_CHANGE', email, { newEmail: email, oldEmail: user.email });
    await this.audit.log(userId, 'EMAIL_CHANGE_REQUESTED', { to: email }, ip);
    return { verificationRequired: true, challengeId, email: maskEmail(email) };
  }

  /** Confirmation par code (avec l'identifiant de la demande) ou par lien : applique la demande en attente. */
  async verifyEmail(input: { challengeId?: string; code?: string; token?: string }, ip?: string | null) {
    const done = await this.verification.consume(input, ip);
    const user = await this.prisma.user.findUnique({ where: { id: done.userId } });
    if (!user) throw new BadRequestException('Compte introuvable');

    if (done.purpose === 'SIGNUP') {
      if (user.status === 'BANNED') throw new UnauthorizedException('Compte banni');
      await this.activate(user.id);
      await this.audit.log(user.id, 'SIGNUP_VERIFIED', undefined, ip);
      return { verified: true, purpose: done.purpose, username: user.username };
    }
    if (done.purpose === 'PASSWORD_CHANGE') {
      if (typeof done.payload.passwordHash !== 'string') throw new BadRequestException('Demande invalide');
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: done.payload.passwordHash, sessionsValidAfter: new Date() } });
      await this.audit.log(user.id, 'PASSWORD_CHANGE', undefined, ip);
      await this.verification.notifyChange(user, "Le mot de passe de ton compte Seeduction vient d'être modifié.");
      return { verified: true, purpose: done.purpose, username: user.username };
    }
    if (done.purpose === 'EMAIL_CHANGE') {
      const next = String(done.payload.newEmail ?? '');
      if (!next) throw new BadRequestException('Demande invalide');
      if (await this.prisma.user.findFirst({ where: { email: { equals: next, mode: 'insensitive' }, id: { not: user.id } }, select: { id: true } })) {
        throw new BadRequestException('Ce courriel est déjà utilisé');
      }
      await this.prisma.user.update({ where: { id: user.id }, data: { email: next } });
      await this.audit.log(user.id, 'EMAIL_CHANGE', { from: user.email, to: next }, ip);
      await this.verification.notifyChange(user, `L'adresse courriel de ton compte Seeduction vient d'être remplacée par ${maskEmail(next)}.`);
      return { verified: true, purpose: done.purpose, username: user.username };
    }
    throw new BadRequestException('Demande invalide');
  }

  get emailVerificationRequired() {
    return this.verification.required;
  }

  get emailResetAvailable() {
    return this.mail.enabled;
  }

  /**
   * « Mot de passe oublié » : envoie un lien par e-mail. La réponse est toujours la même, que l'adresse
   * existe ou non, pour ne pas révéler quels comptes existent ; limité par adresse IP et par compte.
   */
  async forgotPassword(email: string, ip?: string | null) {
    if (!this.mail.enabled) throw new BadRequestException("L'envoi d'e-mails n'est pas configuré : demande un lien de réinitialisation au staff.");
    this.ipLimiter.assertAllowed(`forgot:${ip ?? 'unknown'}`);
    this.ipLimiter.fail(`forgot:${ip ?? 'unknown'}`); // chaque demande compte, réussie ou non

    const clean = String(email ?? '').trim().toLowerCase();
    const user = clean ? await this.prisma.user.findFirst({ where: { email: { equals: clean, mode: 'insensitive' }, status: { in: ['ACTIVE', 'DISABLED'] }, deletedAt: null } }) : null;
    if (user) {
      // Pas plus d'un lien toutes les 5 minutes par compte.
      const recent = await this.prisma.passwordReset.findFirst({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 5 * 60_000) } } });
      if (!recent) {
        await this.prisma.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } });
        const token = randomBytes(32).toString('hex');
        await this.prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) } });
        const link = `${this.mail.siteUrl()}/reset-password?token=${token}`;
        const m = forgotPasswordMail({ name: user.username, url: link });
        await this.mail.send(user.email, m.subject, m.text, m.html);
        await this.audit.log(user.id, 'RESET_LINK_EMAILED', undefined, ip);
      }
    }
    return { sent: true };
  }

  /**
   * Crée un lien de réinitialisation à usage unique et l'envoie par courriel (au plus un envoi toutes les 5 minutes par compte). Sert à la réinitialisation exigée par l'équipe.
   * Renvoie le lien (pour que l'équipe puisse le transmettre autrement si le courriel n'est pas configuré) et si le courriel est parti.
   */
  async sendResetMail(user: { id: string; username: string; email: string }, validHours = 24, ip?: string | null, force = false) {
    if (!force) {
      const recent = await this.prisma.passwordReset.findFirst({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 5 * 60_000) } } });
      if (recent) return { link: null as string | null, sent: false };
    }
    await this.prisma.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } });
    const token = randomBytes(32).toString('hex');
    await this.prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + validHours * 3600_000) } });
    const link = `${this.mail.siteUrl()}/reset-password?token=${token}`;
    let sent = false;
    if (this.mail.enabled) {
      const m = forcedReset({ name: user.username, url: link, hours: validHours });
      await this.mail.send(user.email, m.subject, m.text, m.html);
      sent = true;
      await this.audit.log(user.id, 'RESET_LINK_EMAILED', { forced: true }, ip);
    }
    return { link, sent };
  }

  /** Réinitialisation avec un lien émis par le staff ou reçu par e-mail (usage unique, 1 heure). */
  async resetPassword(token: string, next: string, ip?: string | null) {
    if (String(next ?? '').length < 8) this.assertPassword(next);
    this.ipLimiter.assertAllowed(`reset:${ip ?? 'unknown'}`);
    const row = await this.prisma.passwordReset.findUnique({ where: { tokenHash: sha256(String(token ?? '')) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) {
      this.ipLimiter.fail(`reset:${ip ?? 'unknown'}`);
      throw new BadRequestException('Lien invalide ou expiré : demande-en un nouveau au staff');
    }
    this.assertPassword(next, (await this.prisma.user.findUnique({ where: { id: row.userId }, select: { username: true, email: true } })) ?? {});
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(next, 12), sessionsValidAfter: new Date(), mustResetPassword: false } }),
      this.prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.apiKey.updateMany({ where: { userId: row.userId, revoked: false }, data: { revoked: true } }),
    ]);
    await this.audit.log(row.userId, 'PASSWORD_RESET', undefined, ip);
    return { reset: true };
  }

  /** Dernières connexions du membre (visibles par lui-même, pour repérer un accès suspect). */
  recentLogins(userId: string) {
    return this.prisma.activityLog.findMany({
      where: { userId, action: { in: ['LOGIN', 'LOGIN_FAILED'] } },
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: { id: true, action: true, ip: true, createdAt: true },
    });
  }

  /** Génère un nouveau code d'invitation pour un user (limité par son rang). */
  async createInvite(userId: string, expiresInDays = 7) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true, memberClass: true, donorUntil: true, donorInvites: true, founderAt: true } });
    if (!user) throw new UnauthorizedException();
    const isStaff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user.role);
    if (!isStaff) {
      // Donateur actif : des invitations en plus de celles de son rang.
      // Rang + donateur actif + membre fondateur : des invitations en plus.
      const quota = (INVITE_QUOTA[user.memberClass] ?? 0) + (user.donorUntil && user.donorUntil > new Date() ? user.donorInvites : 0) + (user.founderAt ? FOUNDER.extraInvites : 0);
      const open = await this.prisma.inviteCode.count({ where: { createdById: userId, used: false, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
      if (quota === 0) {
        throw new BadRequestException(`Ton rang (${CLASS_LABELS[user.memberClass]}) ne permet pas encore de créer des invitations : monte en rang, ou achète-en une dans la boutique bonus.`);
      }
      if (open >= quota) throw new BadRequestException(`Tu as déjà ${open} invitation(s) ouverte(s) (maximum ${quota} pour ton rang).`);
    }
    const code = await this.prisma.inviteCode.create({
      data: {
        code: randomBytes(16).toString('hex'),
        createdById: userId,
        expiresAt: new Date(Date.now() + expiresInDays * 86400_000),
      },
    });
    return code;
  }
}
