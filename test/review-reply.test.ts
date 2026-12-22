import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Replied braids');
});
afterAll(() => t.stop());

async function scene() {
  const salon = await t.fixtures.salon({ name: 'Chez Avis' });
  const pro = await t.fixtures.hairdresser();
  const clientId = await t.fixtures.user('client');
  const add = (rating: number, hairdresserId = pro.id, salonId: string | undefined = salon.id) =>
    t.fixtures.booking({
      clientId,
      hairdresserId,
      hairstyleId: braids,
      placeId: salon.placeId,
      rating,
      ...(salonId && { salonId }),
    });
  const reply = (reviewId: string, body: unknown, as = salon.ownerId) =>
    t.call(
      'PUT',
      `salons/${salon.id}/reviews/${reviewId}/reply`,
      { userId: as, role: 'salon_owner' },
      { body },
    );
  return { salon, pro, clientId, add, reply };
}

test('the owner replies, then changes the reply; the client hears once', async () => {
  const { clientId, add, reply } = await scene();
  const review = await add(3);
  const first = await reply(review, '  Thank you ');
  expect(first.statusCode).toBe(200);
  expect(first.json()).toMatchObject({ id: review, rating: 3, reply: { body: 'Thank you' } });
  const second = (await reply(review, 'Thanks, see you soon')).json();
  expect(second.reply).toEqual({
    body: 'Thanks, see you soon',
    repliedAt: first.json().reply.repliedAt,
  });
  const notices = await t.sql`SELECT data->'notice' AS notice FROM pgboss.job
    WHERE name = 'account.notice' AND data->>'userId' = ${clientId}
      AND data->>'channel' = 'push'`;
  expect(notices.map((row) => row.notice)).toEqual([
    { kind: 'salon_review_replied', name: 'Chez Avis' },
  ]);
});

test('reviews are filtered by hairdresser and by reply', async () => {
  const { salon, pro, add, reply } = await scene();
  const other = await t.fixtures.hairdresser();
  const [answered, open, theirs] = [await add(5), await add(4), await add(2, other.id)];
  await reply(answered, 'Thanks');
  const list = async (query: string) => {
    const page = (await t.get(`salons/${salon.id}/reviews?${query}`)).json();
    const ids = page.items.map((item: { id: string }) => item.id).toSorted();
    expect(page.total).toBe(ids.length);
    return ids;
  };
  expect(await list('hasReply=true')).toEqual([answered]);
  expect(await list('hasReply=false')).toEqual([open, theirs].toSorted());
  expect(await list(`hasReply=false&hairdresserId=${pro.id}`)).toEqual([open]);
  expect((await t.get(`salons/${salon.id}/reviews?hasReply=maybe`)).statusCode).toBe(422);
});

test('only the owner, only for reviews of the salon', async () => {
  const { salon, pro, add, reply } = await scene();
  const review = await add(1);
  expect((await reply(review, 'No', (await t.fixtures.salon()).ownerId)).statusCode).toBe(403);
  const url = `salons/${salon.id}/reviews/${review}/reply`;
  const asPro = await t.call('PUT', url, { userId: pro.id, role: 'hairdresser' }, { body: 'No' });
  expect(asPro.statusCode).toBe(403);
  const elsewhere = await add(1, pro.id, '');
  expect((await reply(elsewhere, 'Not ours')).statusCode).toBe(404);
  expect((await reply(uuidv7(), 'Nothing')).statusCode).toBe(404);
  expect((await reply(review, '   ')).statusCode).toBe(422);
});
