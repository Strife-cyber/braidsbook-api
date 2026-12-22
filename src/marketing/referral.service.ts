import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq } from 'drizzle-orm';
import { randomCode } from '../common/codes/random-code.js';
import { DB, type Db } from '../db/db.module.js';
import { loyaltyPointEntries, referralCodes, referrals } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { ReferralDto } from './referral.contracts.js';

@Injectable()
export class ReferralService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async read(clientId: string): Promise<ReferralDto> {
    const [code, [referred], [rewarded]] = await Promise.all([
      this.codeOf(this.db, clientId),
      this.db.select({ total: count() }).from(referrals).where(eq(referrals.sponsorId, clientId)),
      this.db
        .select({ total: count() })
        .from(loyaltyPointEntries)
        .where(
          and(
            eq(loyaltyPointEntries.clientId, clientId),
            eq(loyaltyPointEntries.reason, 'referral_first_booking'),
          ),
        ),
    ]);
    return {
      code,
      referredCount: referred?.total ?? 0,
      rewardedCount: rewarded?.total ?? 0,
    };
  }

  async isValid(code: string): Promise<boolean> {
    return (await this.sponsorOf(this.db, code)) !== undefined;
  }

  // Creates the code when the client has none yet.
  async codeOf(db: Db | Tx, clientId: string): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const [mine] = await db
        .select({ code: referralCodes.code })
        .from(referralCodes)
        .where(eq(referralCodes.clientId, clientId));
      if (mine) return mine.code;
      const [created] = await db
        .insert(referralCodes)
        .values({ clientId, code: randomCode(8) })
        .onConflictDoNothing()
        .returning({ code: referralCodes.code });
      if (created) return created.code;
    }
    throw new Error('Could not generate a unique referral code');
  }

  // An unknown code never blocks registration.
  async linkSponsor(tx: Tx, referredId: string, code: string): Promise<void> {
    const sponsorId = await this.sponsorOf(tx, code);
    if (sponsorId) await tx.insert(referrals).values({ referredId, sponsorId });
  }

  private async sponsorOf(db: Db | Tx, code: string): Promise<string | undefined> {
    const [sponsor] = await db
      .select({ id: referralCodes.clientId })
      .from(referralCodes)
      .where(eq(referralCodes.code, code));
    return sponsor?.id;
  }
}
