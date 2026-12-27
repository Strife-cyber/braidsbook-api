import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, lte } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import type { Env } from '../config/env.js';
import { DB, type Db, ENV } from '../db/db.module.js';
import {
  emailInvitations,
  files,
  hairdressers,
  places,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { placeColumns } from '../geography/place.queries.js';
import type {
  RegisterTeamMemberDto,
  RegistrationResponse,
} from '../identity/registration.contracts.js';
import { RegistrationService } from '../identity/registration.service.js';
import { Mailer } from '../mail/mailer.js';
import { teamInvitationEmail } from '../mail/templates.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type {
  EmailInvitationDto,
  EmailInvitationPageDto,
  FoundInvitationDto,
} from './email-invitation.contracts.js';
import { InvitationService, invitationDays } from './invitation.service.js';
import { hashInvitationCode, newInvitationCode } from './invitation-code.js';
import { joinLink } from './join-page.js';
import { TeamMemberService } from './team-member.service.js';

const DAY_MS = 86_400_000;
type Saved = Pick<typeof emailInvitations.$inferSelect, 'codeHash' | 'invitedBy' | 'expiresAt'>;
const shown = {
  id: emailInvitations.id,
  email: emailInvitations.email,
  expiresAt: emailInvitations.expiresAt,
};

// The salon only knows an email. Whoever opens that mail brings their own name and password, or the
// hairdresser account they have. Only invitations waiting for an answer exist.
@Injectable()
export class EmailInvitationService {
  private readonly logger = new Logger(EmailInvitationService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly settings: SettingsService,
    private readonly members: TeamMemberService,
    private readonly invitations: InvitationService,
    private readonly registration: RegistrationService,
    private readonly mailer: Mailer,
    private readonly fileUrls: FileUrls,
  ) {}

  // Asked again for the same email, the new code replaces the old one. The mail leaves once all is
  // saved: a slow mail server must not keep the database waiting.
  async invite(ownerId: string, salonId: string, email: string): Promise<EmailInvitationDto> {
    await this.access.requireOwner(ownerId, salonId);
    const code = newInvitationCode();
    const { invitation, previous, content } = await this.db.transaction(async (tx) => {
      const [salon] = await tx
        .select({ name: salons.name, language: userProfiles.language })
        .from(salons)
        .innerJoin(userProfiles, eq(userProfiles.userId, salons.ownerId))
        .where(and(eq(salons.id, salonId), eq(salons.status, 'active')));
      if (!salon) throw new AppError('auth.forbidden');
      const invited = await this.requireInvitable(tx, email);
      await this.members.requireSeat(tx, ownerId, salonId);
      const days = await this.settings.get(invitationDays, tx);
      const [previous] = await tx
        .select({
          codeHash: emailInvitations.codeHash,
          invitedBy: emailInvitations.invitedBy,
          expiresAt: emailInvitations.expiresAt,
        })
        .from(emailInvitations)
        .where(
          and(
            eq(emailInvitations.salonId, salonId),
            eq(emailInvitations.email, email),
            this.isLive(),
          ),
        )
        .for('update');
      const invitation = await this.save(tx, { salonId, email, invitedBy: ownerId }, code, days);
      const mail = { salon: salon.name, link: joinLink(this.env, code), days };
      const content = teamInvitationEmail(invited?.language ?? salon.language, mail);
      return { invitation, previous, content };
    });
    await this.mailer.send({ to: email, ...content }).catch(async () => {
      await this.takeBack(invitation.id, code, previous);
      // The mail server's own error may hold the address.
      this.logger.error(`Could not send the mail of invitation ${invitation.id}`);
      throw new AppError('common.internal');
    });
    return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
  }

  // The mail did not leave: the link they already have works again. Nothing changes when the salon
  // invited them once more meanwhile.
  private async takeBack(id: string, code: string, previous: Saved | undefined): Promise<void> {
    const sameCode = and(
      eq(emailInvitations.id, id),
      eq(emailInvitations.codeHash, this.hash(code)),
    );
    if (previous) await this.db.update(emailInvitations).set(previous).where(sameCode);
    else await this.db.delete(emailInvitations).where(sameCode);
  }

  private async save(
    tx: Tx,
    { salonId, email, invitedBy }: { salonId: string; email: string; invitedBy: string },
    code: string,
    days: number,
  ) {
    const now = this.clock.now();
    // Of every salon: these are addresses of people who may never have heard of us.
    await tx.delete(emailInvitations).where(lte(emailInvitations.expiresAt, now));
    const expiresAt = new Date(now.getTime() + days * DAY_MS);
    const values = { codeHash: this.hash(code), invitedBy, expiresAt };
    const [invitation] = await tx
      .insert(emailInvitations)
      .values({ id: uuidv7(), salonId, email, ...values })
      .onConflictDoUpdate({
        target: [emailInvitations.salonId, emailInvitations.email],
        set: values,
      })
      .returning(shown);
    if (!invitation) throw new AppError('common.internal');
    return invitation;
  }

  async sent(
    ownerId: string,
    salonId: string,
    page: PaginationQuery,
  ): Promise<EmailInvitationPageDto> {
    await this.access.requireOwner(ownerId, salonId);
    const where = and(eq(emailInvitations.salonId, salonId), this.isLive());
    const [[counted], rows] = await Promise.all([
      this.db.select({ total: count() }).from(emailInvitations).where(where),
      this.db
        .select(shown)
        .from(emailInvitations)
        .where(where)
        .orderBy(desc(emailInvitations.expiresAt), asc(emailInvitations.id))
        .limit(page.limit)
        .offset(page.offset),
    ]);
    const items = rows.map((row) => ({ ...row, expiresAt: row.expiresAt.toISOString() }));
    return makePage(items, counted?.total ?? 0, page);
  }

  async withdraw(ownerId: string, salonId: string, invitationId: string): Promise<void> {
    await this.access.requireOwner(ownerId, salonId);
    const gone = await this.db
      .delete(emailInvitations)
      .where(
        and(
          eq(emailInvitations.id, invitationId),
          eq(emailInvitations.salonId, salonId),
          this.isLive(),
        ),
      )
      .returning({ id: emailInvitations.id });
    if (gone.length === 0) throw new AppError('common.not_found');
  }

  async find(code: string): Promise<FoundInvitationDto> {
    const { salon, email } = await this.read(code);
    const { logoKey, countryCode: _, ...shownSalon } = salon;
    const [account] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));
    const logoUrl = logoKey && this.fileUrls.publicUrl(logoKey);
    return { salon: { ...shownSalon, logoUrl }, email, hasAccount: account !== undefined };
  }

  async register({ code, ...person }: RegisterTeamMemberDto): Promise<RegistrationResponse> {
    const { salon, email } = await this.read(code);
    const { countryCode, place } = salon;
    return this.registration.registerInvited(
      { ...person, email, countryCode },
      place.id,
      async (tx, hairdresserId) => {
        const salonId = await this.take(tx, code);
        await this.invitations.join(tx, { salonId, hairdresserId });
      },
    );
  }

  // Any hairdresser account will do: they may have signed up with another email.
  async accept(hairdresserId: string, code: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.invitations.lockHairdresser(tx, hairdresserId);
      const salonId = await this.take(tx, code);
      await this.invitations.join(tx, { salonId, hairdresserId });
    });
  }

  private async read(code: string) {
    const [row] = await this.db
      .select({
        email: emailInvitations.email,
        salon: {
          id: salons.id,
          name: salons.name,
          logoKey: files.storageKey,
          countryCode: places.countryCode,
        },
        place: placeColumns,
      })
      .from(emailInvitations)
      .innerJoin(salons, eq(salons.id, emailInvitations.salonId))
      .innerJoin(places, eq(places.id, salons.placeId))
      .leftJoin(files, eq(files.id, salons.logoFileId))
      .where(and(this.hasCode(code), eq(salons.status, 'active')));
    if (!row) throw new AppError('salon.invitation_invalid');
    return { email: row.email, salon: { ...row.salon, place: row.place } };
  }

  // Two answers with one code: the second one finds nothing.
  private async take(tx: Tx, code: string): Promise<string> {
    const [taken] = await tx
      .delete(emailInvitations)
      .where(this.hasCode(code))
      .returning({ salonId: emailInvitations.salonId });
    if (!taken) throw new AppError('salon.invitation_invalid');
    return taken.salonId;
  }

  // The account of that email, when there is one.
  private async requireInvitable(tx: Tx, email: string) {
    const [account] = await tx
      .select({
        id: users.id,
        hairdresserId: hairdressers.userId,
        language: userProfiles.language,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(hairdressers, eq(hairdressers.userId, users.id))
      .where(eq(users.email, email));
    if (!account) return null;
    // A client or a salon owner cannot be in a team with that account.
    if (!account.hairdresserId) throw new AppError('auth.email_taken');
    await this.invitations.requireFree(tx, account.id);
    return account;
  }

  private hasCode(code: string) {
    return and(eq(emailInvitations.codeHash, this.hash(code)), this.isLive());
  }

  private isLive() {
    return gt(emailInvitations.expiresAt, this.clock.now());
  }

  private hash(code: string): string {
    return hashInvitationCode(this.env.JWT_SECRET, code);
  }
}
