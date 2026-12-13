import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { permsOf } from '../common/utils/family-perms';
import { ADULT_LOCKED_CODE, ADULT_PIN_LOCK_MINUTES, ADULT_PIN_MAX_FAILURES, ADULT_UNLOCK_MS, DEFAULT_ADULT_PIN, isAdultPin } from '../common/utils/adult-vod';
import { AttemptLimiter } from '../common/utils/attempt-limiter';

const USER_SELECT = { showAdult: true, parentId: true, profilePerms: true, profileType: true, adultPinHash: true, adultPinFailures: true, adultPinLockedUntil: true } as const;

/**
 * Section « XXX » de Seeduction TV. Elle n'existe que pour le membre (ou le profil) qui a activé le contenu adulte sur le site, et s'ouvre avec un NIP à quatre chiffres
 * (« 0000 » tant qu'il n'est pas changé). Le NIP est vérifié ICI : la réussite donne à l'appareil un laissez-passer, exigé pour tout ce qui touche à cette section.
 * Les laissez-passer sont en mémoire (serveur unique) : après un redémarrage, on retape le NIP.
 */
@Injectable()
export class VodAdultService {
  private passes = new Map<string, { userId: string; expiresAt: number }>();

  constructor(private prisma: PrismaService) {}

  private async user(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
    if (!u) throw new NotFoundException('Compte introuvable');
    return u;
  }

  private static allowed(u: { showAdult: boolean; parentId: string | null; profilePerms: unknown; profileType: string | null }) {
    return u.showAdult && (!u.parentId || permsOf(u).adult);
  }

  async enabled(userId: string): Promise<boolean> {
    return VodAdultService.allowed(await this.user(userId));
  }

  /** Pour l'application et le site : la section est-elle activée, le NIP est-il encore « 0000 », cet appareil est-il déjà passé ? */
  async state(userId: string, pass?: string | null) {
    const u = await this.user(userId);
    const enabled = VodAdultService.allowed(u);
    return { enabled, defaultPin: !u.adultPinHash, unlocked: enabled && this.holds(userId, pass) };
  }

  private holds(userId: string, pass?: string | null): boolean {
    if (!pass) return false;
    const hit = this.passes.get(pass);
    if (!hit || hit.userId !== userId) return false;
    if (hit.expiresAt < Date.now()) { this.passes.delete(pass); return false; }
    hit.expiresAt = Date.now() + ADULT_UNLOCK_MS;
    return true;
  }

  /** La section est-elle ouverte pour cette demande (activée sur le site ET NIP saisi sur cet appareil) ? */
  async isOpen(userId: string, pass?: string | null): Promise<boolean> {
    return this.holds(userId, pass) && this.enabled(userId);
  }

  /** Refus si la section est fermée : « introuvable » quand le membre ne l'a pas activée, « verrouillée » (423) quand il manque le NIP. */
  async assertOpen(userId: string, pass?: string | null): Promise<void> {
    if (!(await this.enabled(userId))) throw new NotFoundException('Titre introuvable');
    if (!this.holds(userId, pass)) throw new HttpException({ statusCode: 423, code: ADULT_LOCKED_CODE, message: 'Entre ton NIP pour ouvrir la section XXX.' }, 423);
  }

  private pinShort = new AttemptLimiter(5, 10 * 60_000);
  private pinLong = new AttemptLimiter(20, 24 * 3_600_000);

  /** Compte les essais ratés et bloque quelques minutes après trop d'erreurs (4 chiffres se devinent vite sinon). */
  private async attempt(userId: string, u: { adultPinFailures: number; adultPinLockedUntil: Date | null }, ok: () => Promise<boolean>, wrong: string): Promise<void> {
    if (u.adultPinLockedUntil && u.adultPinLockedUntil > new Date()) {
      const minutes = Math.ceil((u.adultPinLockedUntil.getTime() - Date.now()) / 60_000);
      throw new HttpException(`Trop d'essais : réessaie dans ${minutes} minute${minutes > 1 ? 's' : ''}.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    // Comptés AVANT la vérification (essais simultanés) : 5 par 10 minutes et 20 par jour, en mémoire ; annulés si le NIP est bon. Le verrou en base ci-dessous reste en place.
    this.pinShort.assertAllowed(userId);
    this.pinLong.assertAllowed(userId);
    this.pinShort.fail(userId);
    this.pinLong.fail(userId);
    if (await ok()) {
      this.pinShort.reset(userId);
      this.pinLong.unfail(userId);
      if (u.adultPinFailures || u.adultPinLockedUntil) await this.prisma.user.update({ where: { id: userId }, data: { adultPinFailures: 0, adultPinLockedUntil: null } });
      return;
    }
    const failures = u.adultPinFailures + 1;
    const lock = failures >= ADULT_PIN_MAX_FAILURES;
    await this.prisma.user.update({ where: { id: userId }, data: { adultPinFailures: lock ? 0 : failures, adultPinLockedUntil: lock ? new Date(Date.now() + ADULT_PIN_LOCK_MINUTES * 60_000) : null } });
    // 400 et jamais 401/403 : l'application et le site prendraient ceux-là pour une session expirée.
    throw new BadRequestException(lock ? `${wrong} Trop d'essais : réessaie dans ${ADULT_PIN_LOCK_MINUTES} minutes.` : wrong);
  }

  private static matches(hash: string | null, pin: string) {
    return hash ? bcrypt.compare(pin, hash) : Promise.resolve(pin === DEFAULT_ADULT_PIN);
  }

  async unlock(userId: string, pin: unknown) {
    const u = await this.user(userId);
    if (!VodAdultService.allowed(u)) throw new NotFoundException("La section XXX n'est pas activée dans ton compte.");
    if (!isAdultPin(pin)) throw new BadRequestException('Le NIP a quatre chiffres.');
    await this.attempt(userId, u, () => VodAdultService.matches(u.adultPinHash, pin), 'NIP incorrect.');
    const now = Date.now();
    for (const [k, v] of this.passes) if (v.expiresAt < now) this.passes.delete(k);
    if (this.passes.size > 5000) this.passes.clear();
    const pass = randomBytes(24).toString('hex');
    this.passes.set(pass, { userId, expiresAt: now + ADULT_UNLOCK_MS });
    return { pass, defaultPin: !u.adultPinHash };
  }

  lock(pass?: string | null) {
    if (pass) this.passes.delete(pass);
    return { ok: true };
  }

  /**
   * Changer le NIP : avec le NIP actuel (application) ou avec le mot de passe du compte (site, et NIP oublié). Tous les laissez-passer en cours tombent.
   */
  async changePin(userId: string, accountId: string, body: { newPin?: unknown; currentPin?: unknown; password?: unknown }) {
    const u = await this.user(userId);
    const newPin = body?.newPin;
    if (!isAdultPin(newPin)) throw new BadRequestException('Le nouveau NIP a quatre chiffres.');
    const password = typeof body?.password === 'string' ? body.password : '';
    if (password) {
      const account = await this.prisma.user.findUnique({ where: { id: accountId }, select: { passwordHash: true } });
      await this.attempt(userId, u, async () => !!account && bcrypt.compare(password, account.passwordHash), 'Mot de passe incorrect.');
    } else {
      const current = body?.currentPin;
      if (!isAdultPin(current)) throw new BadRequestException('Entre ton NIP actuel. Jamais changé ? Vois le Wiki (guide de Seeduction TV).');
      await this.attempt(userId, u, () => VodAdultService.matches(u.adultPinHash, current), 'NIP actuel incorrect.');
    }
    await this.prisma.user.update({ where: { id: userId }, data: { adultPinHash: newPin === DEFAULT_ADULT_PIN ? null : await bcrypt.hash(newPin, 10), adultPinFailures: 0, adultPinLockedUntil: null } });
    for (const [k, v] of this.passes) if (v.userId === userId) this.passes.delete(k);
    return { ok: true, defaultPin: newPin === DEFAULT_ADULT_PIN };
  }
}
