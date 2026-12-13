import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../common/prisma.service';
import { ALL_PERMS, permsOf, type Perms } from '../../common/utils/family-perms';
import { lockState } from '../../lockdown/lockdown-state';
import { jwtSecret } from '../../common/utils/secret';
import { loadIdentity, sessionRefusal } from '../../common/utils/session-identity';

export interface JwtPayload {
  sub: string;
  username: string;
  role: string;
  /** Compte principal d'un profil famille (absent pour un compte ordinaire et pour le profil principal). */
  acct?: string;
  /** « account » : jeton de quelques minutes qui ne sert qu'à choisir un profil. */
  scope?: 'account';
  /** Jeton de choix de profil obtenu en quittant un profil secondaire (et non par le mot de passe) : il ne donne pas accès au profil principal sans son NIP. */
  viaProfile?: boolean;
  /** Compte famille actif (le sélecteur de profil a été passé). */
  fam?: boolean;
  iat?: number;
}

/** Ce que les contrôleurs lisent dans req.user. `userId` est le PROFIL actif ; `accountId` le compte (ratio, points, passkey, sécurité). */
export interface AuthUser {
  userId: string;
  accountId: string;
  username: string;
  role: string;
  scope: 'account' | 'profile';
  isMaster: boolean;
  fam: boolean;
  /** Voir JwtPayload.viaProfile. */
  viaProfile?: boolean;
  /** Droits accordés par le profil principal (tout est permis au profil principal et aux comptes sans profils). */
  perms: Perms;
  /** La 2FA est activée sur ce compte (inconnu pour un profil famille : `undefined`). */
  twoFactor?: boolean;
}

const CHECK_TTL_MS = 15_000;

/** La veille de Seeduction TV (application fermée mais joignable) n'est pas une visite du membre : elle ne touche pas « Vu la dernière fois ». */
export const isStandbyPing = (req: any) => req?.method === 'POST' && String(req?.originalUrl ?? req?.url ?? '').split('?')[0].endsWith('/vod/devices/ping') && req?.body?.standby === true;
interface Checked { at: number; blocked: boolean; perms: Perms; refusal?: string | null }

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private checked = new Map<string, Checked>();
  private touched = new Map<string, number>();

  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret(),
      passReqToCallback: true,
    });
  }

  /** La dernière activité du compte (« Vu la dernière fois… ») suit ses requêtes, au plus une écriture toutes les 5 minutes. */
  private touch(accountId: string) {
    const now = Date.now();
    if (now - (this.touched.get(accountId) ?? 0) < 5 * 60_000) return;
    if (this.touched.size > 5000) this.touched.clear();
    this.touched.set(accountId, now);
    void this.prisma.user.update({ where: { id: accountId }, data: { lastSeenAt: new Date(), lastVisitAt: new Date() } }).catch(() => undefined);
  }

  async validate(req: any, payload: JwtPayload): Promise<AuthUser> {
    // Après une alerte générale, toutes les sessions ouvertes avant elle sont coupées : tout le monde doit se reconnecter.
    if (lockState.tokenRevoked(payload.iat)) throw new UnauthorizedException('Session expirée : reconnecte-toi');
    if (payload.scope === 'account') {
      this.touch(payload.sub);
      return { userId: payload.sub, accountId: payload.sub, username: payload.username, role: payload.role, scope: 'account', isMaster: true, fam: false, perms: ALL_PERMS, viaProfile: !!payload.viaProfile };
    }
    let perms: Perms = ALL_PERMS;
    let role = payload.role;
    let twoFactor: boolean | undefined;
    if (!payload.acct) {
      // Le jeton dure 7 jours : le rôle et l'état du compte sont relus (au plus toutes les 15 secondes), pour qu'un membre banni, un compte désactivé ou un membre de l'équipe
      // rétrogradé perde ses droits tout de suite, et qu'un changement de mot de passe coupe les sessions ouvertes avant lui.
      const id = await loadIdentity(this.prisma, payload.sub);
      const refusal = sessionRefusal(id, payload.iat);
      if (refusal) throw new UnauthorizedException(refusal);
      role = id!.role;
      twoFactor = id!.twoFactor;
    }
    if (payload.acct) {
      // Profil d'un compte famille : bloqué par le profil principal, ou compte principal banni = accès coupé tout de suite ;
      // les droits sont relus à chaque quinzaine de secondes (le profil principal peut les changer à tout moment).
      let hit = this.checked.get(payload.sub);
      if (!hit || Date.now() - hit.at >= CHECK_TTL_MS) {
        const row = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { parentId: true, profileBlocked: true, profilePerms: true, profileType: true, parent: { select: { status: true } } } });
        // Le compte principal compte aussi : mot de passe changé, « se déconnecter partout », compte désactivé ou à réinitialiser coupent aussi les profils et les appareils déjà connectés.
        const refusal = sessionRefusal(await loadIdentity(this.prisma, payload.acct), payload.iat);
        hit = { at: Date.now(), blocked: !row || row.parentId !== payload.acct || row.profileBlocked || row.parent?.status === 'BANNED', perms: row ? permsOf(row) : permsOf({ parentId: payload.acct }), refusal };
        this.checked.set(payload.sub, hit);
        if (this.checked.size > 500) this.checked.clear();
      }
      if (hit.blocked) throw new UnauthorizedException('Ce profil est bloqué');
      if (hit.refusal) throw new UnauthorizedException(hit.refusal);
      perms = hit.perms;
    }
    if (!isStandbyPing(req)) this.touch(payload.acct ?? payload.sub);
    return {
      userId: payload.sub,
      accountId: payload.acct ?? payload.sub,
      username: payload.username,
      role,
      scope: 'profile',
      isMaster: !payload.acct,
      fam: !!payload.fam,
      perms,
      twoFactor,
    };
  }
}
