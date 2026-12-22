import { ReservationWriter } from '../../src/booking/reservation-writer.service.js';
import { DB, type Db } from '../../src/db/db.module.js';
import type { startTestApp } from './fixtures.js';

type TestApp = Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<TestApp['call']>[2]>;

// A booking made as the API makes it, with its chat.
export async function startChat(t: TestApp, hairstyleId: string, inSalon = false) {
  const pro = await t.fixtures.hairdresser({ firstName: 'Pro' });
  const salon = inSalon ? await t.fixtures.salon() : undefined;
  const clientId = await t.fixtures.user('client', 'Cleo', 'One');
  const reservation = await t.app.get<Db>(DB).transaction((tx) =>
    t.app.get(ReservationWriter).add(tx, {
      clientId,
      hairdresserId: pro.id,
      salonId: salon?.id ?? null,
      hairstyleId,
      placeId: pro.placeId,
      startsAt: new Date('2030-01-07T09:00:00Z'),
      durationMinutes: 60,
      price: 4500,
      mode: 'pro_place',
      status: 'accepted',
    }),
  );
  const [row] = await t.sql`SELECT id FROM conversations WHERE reservation_id = ${reservation.id}`;
  const url = `chat/conversations/${row?.id}`;
  return {
    id: row?.id as string,
    url,
    reservationId: reservation.id,
    client: { userId: clientId, role: 'client' } as As,
    pro: { userId: pro.id, role: 'hairdresser' } as As,
    owner: { userId: salon?.ownerId ?? '', role: 'salon_owner' } as As,
    say: async (as: As, body: string) =>
      (await t.call('POST', `${url}/messages`, as, { body })).json(),
  };
}
