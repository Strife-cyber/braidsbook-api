import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
const CARE = 9301;
beforeAll(async () => {
  t = await startTestApp();
  await t.sql`INSERT INTO product_categories (id, name) VALUES (${CARE}, 'Soins F')`;
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
const client = async (firstName = 'Binta'): Promise<As> => ({
  userId: await t.fixtures.user('client', firstName, 'Ba'),
  role: 'client',
});
async function onSale(sellerId?: string) {
  const id = uuidv7();
  const owner = sellerId ?? (await client('Awa')).userId;
  await t.sql`INSERT INTO products (id, seller_id, category_id, name, price, stock_quantity)
    VALUES (${id}, ${owner}, ${CARE}, 'Shea', 1200, 5)`;
  return { id, sellerId: owner };
}
async function ordered(as: As, product: { id: string; sellerId: string }, status = 'delivered') {
  const id = uuidv7();
  await t.sql`INSERT INTO orders (id, buyer_id, seller_id, fulfillment, status)
    VALUES (${id}, ${as.userId}, ${product.sellerId}, 'pickup', ${status})`;
  await t.sql`INSERT INTO order_items (order_id, product_id, quantity, unit_price)
    VALUES (${id}, ${product.id}, 1, 1200)`;
}

test('a client saves products and finds those still on sale', async () => {
  const as = await client();
  const [kept, gone] = [await onSale(), await onSale()];
  const saved = async () =>
    (await t.call('GET', 'products/me/favorites', as))
      .json()
      .items.map((item: { id: string }) => item.id);
  for (const { id } of [kept, kept, gone]) {
    expect((await t.call('PUT', `products/${id}/favorite`, as)).statusCode).toBe(204);
  }
  expect(await saved()).toEqual([gone.id, kept.id]);
  await t.sql`UPDATE products SET status = 'archived' WHERE id = ${gone.id}`;
  expect(await saved()).toEqual([kept.id]);
  expect((await t.call('PUT', `products/${gone.id}/favorite`, as)).statusCode).toBe(404);
  expect((await t.call('DELETE', `products/${kept.id}/favorite`, as)).statusCode).toBe(204);
  expect(await saved()).toEqual([]);
  const owner: As = { userId: await t.fixtures.user('salon_owner'), role: 'salon_owner' };
  expect((await t.call('GET', 'products/me/favorites', owner)).statusCode).toBe(403);
});

test('whoever received a product reviews it once, and may change or remove it', async () => {
  const [as, product] = [await client(), await onSale()];
  const mine = `products/${product.id}/reviews/me`;
  const write = (body: object, who = as) => t.call('PUT', mine, who, body);
  expect((await write({ rating: 5 })).json().code).toBe('product.not_received');
  await ordered(as, product, 'ready');
  expect((await write({ rating: 5 })).json().code).toBe('product.not_received');
  await ordered(as, product);
  expect((await t.call('GET', mine, as)).statusCode).toBe(404);

  const sent = await Promise.all([write({ rating: 5 }), write({ rating: 5 })]);
  expect(sent.map((res) => res.statusCode)).toEqual([200, 200]);
  // Ordering again does not give a second review.
  await ordered(as, product);
  const changed = (await write({ rating: 4, comment: ' Nickel ! ' })).json();
  expect(changed).toEqual({
    rating: 4,
    comment: 'Nickel !',
    createdAt: sent[0]?.json().createdAt,
    author: { id: as.userId, firstName: 'Binta', lastName: 'Ba', avatarUrl: null },
  });

  const other = await client('Coumba');
  await ordered(other, product);
  await write({ rating: 1 }, other);
  const list = (await t.get(`products/${product.id}/reviews?limit=1`)).json();
  expect(list).toMatchObject({
    total: 2,
    hasNext: true,
    items: [{ rating: 1, author: { firstName: 'Coumba' } }],
  });
  const read = async () => (await t.get(`products/${product.id}`)).json().rating;
  expect(await read()).toEqual({ average: 2.5, count: 2 });

  expect((await t.call('DELETE', mine, other)).statusCode).toBe(204);
  expect((await t.call('DELETE', mine, other)).statusCode).toBe(404);
  expect(await read()).toEqual({ average: 4, count: 1 });
  expect((await write({ rating: 6 })).statusCode).toBe(422);
  expect((await t.get(`products/${uuidv7()}/reviews`)).statusCode).toBe(404);
});

test('products are sorted by rating, those without one last', async () => {
  const as = await client();
  const none = await onSale();
  const [poor, great] = [await onSale(none.sellerId), await onSale(none.sellerId)];
  for (const [product, rating] of [
    [poor, 2],
    [great, 5],
  ] as const) {
    await ordered(as, product);
    await t.call('PUT', `products/${product.id}/reviews/me`, as, { rating });
  }
  const res = await t.get(`products?sellerId=${none.sellerId}&sort=rating`);
  const ids = res.json().items.map((item: { id: string }) => item.id);
  expect(ids).toEqual([great.id, poor.id, none.id]);
});
