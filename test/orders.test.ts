import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
const CARE = 9201;
beforeAll(async () => {
  t = await startTestApp();
  await t.sql`INSERT INTO product_categories (id, name) VALUES (${CARE}, 'Soins O')`;
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const PARIS = {
  label: '1 rue de Rivoli, Paris',
  latitude: 48.8556,
  longitude: 2.3601,
  countryCode: 'FR',
};
const person = async (role: As['role'], firstName: string): Promise<As> => ({
  userId: await t.fixtures.user(role, firstName, 'Ba'),
  role,
});
const product = async (as: As, name: string, amount: number, stockQuantity = 5) =>
  (
    await t.call('POST', 'products', as, {
      name,
      price: EUR(amount),
      categoryId: CARE,
      stockQuantity,
    })
  ).json().id as string;
const order = (as: As, items: Record<string, number>, over: object = {}) =>
  t.call('POST', 'products/orders', as, {
    items: Object.entries(items).map(([productId, quantity]) => ({ productId, quantity })),
    fulfillment: 'pickup',
    ...over,
  });
const act = (as: As, id: string, action: string, body?: object) =>
  t.call('POST', `products/orders/${id}/${action}`, as, body);
const stockOf = async (id: string) =>
  (await t.sql`SELECT stock_quantity AS n FROM products WHERE id = ${id}`)[0]?.n;
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'push' ORDER BY created_on`
  ).map((row) => row.notice);

async function scene() {
  const [seller, buyer] = [await person('hairdresser', 'Awa'), await person('client', 'Binta')];
  const [oil, comb] = [await product(seller, 'Oil', 1200), await product(seller, 'Comb', 300)];
  return { seller, buyer, oil, comb };
}

test('an order takes the stock, tells the seller and goes through to the buyer', async () => {
  const { seller, buyer, oil, comb } = await scene();
  const res = await order(
    buyer,
    { [oil]: 2, [comb]: 1 },
    { fulfillment: 'delivery', deliveryPlace: PARIS, note: 'Ring twice' },
  );
  expect(res.statusCode).toBe(201);
  const placed = res.json();
  expect(placed).toEqual({
    id: expect.any(String),
    status: 'pending',
    fulfillment: 'delivery',
    deliveryPlace: { ...PARIS, id: expect.any(String), timezone: 'Europe/Paris' },
    note: 'Ring twice',
    items: [
      {
        productId: comb,
        name: 'Comb',
        imageUrl: null,
        quantity: 1,
        unitPrice: EUR(300),
        total: EUR(300),
      },
      {
        productId: oil,
        name: 'Oil',
        imageUrl: null,
        quantity: 2,
        unitPrice: EUR(1200),
        total: EUR(2400),
      },
    ],
    total: EUR(2700),
    buyer: { id: buyer.userId, firstName: 'Binta', lastName: 'Ba', avatarUrl: null, phone: null },
    seller: {
      id: seller.userId,
      type: 'hairdresser',
      name: 'Awa Ba',
      avatarUrl: null,
      salonId: null,
      phone: null,
    },
    createdAt: expect.any(String),
  });
  expect([await stockOf(oil), await stockOf(comb)]).toEqual([3, 4]);

  // A new price does not change what was ordered.
  await t.call('PUT', `products/${oil}`, seller, { price: EUR(9900) });
  const confirmed = (await act(seller, placed.id, 'confirm')).json();
  expect(confirmed).toMatchObject({
    status: 'confirmed',
    total: EUR(2700),
    buyer: { phone: '+33600000000' },
    seller: { phone: '+33600000000' },
  });
  expect((await act(seller, placed.id, 'ready')).json().status).toBe('ready');
  expect((await act(buyer, placed.id, 'deliver')).json().status).toBe('delivered');
  expect((await act(seller, placed.id, 'deliver')).json().code).toBe('order.status_conflict');

  const told = await noticesOf(seller.userId);
  expect(told.map((notice) => notice.kind)).toEqual(['order_placed', 'order_received']);
  expect(told[0]).toMatchObject({
    orderId: placed.id,
    name: 'Binta',
    count: 3,
    total: EUR(2700),
    isDelivery: true,
  });
  const kinds = (await noticesOf(buyer.userId)).map((notice) => notice.kind);
  expect(kinds).toEqual(['order_confirmed', 'order_ready']);
});

test('a confirmed order says null for a seller without a phone', async () => {
  const { seller, buyer, oil } = await scene();
  const { id } = (await order(buyer, { [oil]: 1 })).json();
  // As imported from the old database.
  await t.sql`UPDATE user_profiles SET phone = '' WHERE user_id = ${seller.userId}`;
  expect((await act(seller, id, 'confirm')).json().seller.phone).toBeNull();
});

test('cancelling puts the stock back, as long as the side may still do it', async () => {
  const { seller, buyer, oil } = await scene();
  const place = async () => (await order(buyer, { [oil]: 2 })).json().id as string;
  const first = await place();
  expect((await act(buyer, first, 'cancel', { reason: 'Too late' })).json().status).toBe(
    'cancelled',
  );
  expect(await stockOf(oil)).toBe(5);
  expect((await act(buyer, first, 'cancel', {})).json().code).toBe('order.status_conflict');
  expect(await stockOf(oil)).toBe(5);
  expect((await noticesOf(seller.userId)).at(-1)).toMatchObject({
    kind: 'order_withdrawn',
    reason: 'Too late',
  });

  const second = await place();
  await act(seller, second, 'confirm');
  expect((await act(buyer, second, 'cancel', {})).json().code).toBe('order.status_conflict');
  expect((await act(seller, second, 'cancel', {})).json().status).toBe('cancelled');
  expect((await noticesOf(buyer.userId)).at(-1).kind).toBe('order_cancelled');

  const third = await place();
  await act(seller, third, 'confirm');
  await act(seller, third, 'ready');
  expect((await act(seller, third, 'cancel', {})).json().code).toBe('order.status_conflict');
  expect(await stockOf(oil)).toBe(3);
});

test('the last item goes to one of two buyers at once', async () => {
  const { seller, buyer } = await scene();
  const other = await person('client', 'Coumba');
  const [a, b] = [await product(seller, 'Last A', 100, 1), await product(seller, 'Last B', 100, 1)];
  const sent = await Promise.all([
    order(buyer, { [a]: 1, [b]: 1 }),
    order(other, { [b]: 1, [a]: 1 }),
  ]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 409]);
  expect(sent.find((res) => res.statusCode === 409)?.json().code).toBe('order.out_of_stock');
  expect([await stockOf(a), await stockOf(b)]).toEqual([0, 0]);
});

test('an order that cannot be filled is refused and takes nothing', async () => {
  const { seller, buyer, oil, comb } = await scene();
  const code = async (items: Record<string, number>, over: object = {}, as = buyer) =>
    (await order(as, items, over)).json().code;
  const elsewhere = await product(await person('client', 'Demba'), 'Clip', 100);
  expect(await code({ [oil]: 1, [elsewhere]: 1 })).toBe('order.several_sellers');
  expect(await code({ [comb]: 1, [oil]: 6 })).toBe('order.out_of_stock');
  const own = await product(buyer, 'Own', 100);
  expect(await code({ [own]: 1 })).toBe('order.own_product');
  const abroad = { ...PARIS, countryCode: 'CM' };
  expect(await code({ [oil]: 1 }, { fulfillment: 'delivery', deliveryPlace: abroad })).toBe(
    'order.other_country',
  );
  await t.call('POST', `products/${comb}/archive`, seller);
  expect(await code({ [oil]: 1, [comb]: 1 })).toBe('order.product_unavailable');
  expect(await stockOf(oil)).toBe(5);
  for (const [items, over] of [
    [{}, {}],
    [{ [oil]: 0 }, {}],
    [{ [oil]: 1 }, { fulfillment: 'delivery' }],
    [{ [oil]: 1 }, { deliveryPlace: PARIS }],
    [
      {},
      {
        items: [
          { productId: oil, quantity: 1 },
          { productId: oil, quantity: 1 },
        ],
      },
    ],
  ] as const) {
    expect(await code(items, over)).toBe('common.validation_failed');
  }
  expect((await order(seller, { [oil]: 1 })).statusCode).toBe(403);
});

test('an order is only for its two sides', async () => {
  const { seller, buyer, oil } = await scene();
  const { id } = (await order(buyer, { [oil]: 1 })).json();
  const stranger = await person('client', 'Eve');
  const read = (as: As, path: string) => t.call('GET', `products/orders/${path}`, as);
  expect((await read(stranger, id)).statusCode).toBe(404);
  for (const action of ['confirm', 'ready', 'deliver', 'cancel']) {
    expect((await act(stranger, id, action, {})).statusCode).toBe(404);
  }
  expect((await act(buyer, id, 'confirm')).statusCode).toBe(403);
  expect((await act(buyer, id, 'ready')).statusCode).toBe(403);
  expect((await act(seller, id, 'ready')).json().code).toBe('order.status_conflict');
  expect((await read(seller, id)).json()).toEqual((await read(buyer, id)).json());

  expect((await read(buyer, 'my')).json()).toMatchObject({ total: 1, items: [{ id }] });
  expect((await read(buyer, 'my?status=ready')).json().total).toBe(0);
  expect((await read(buyer, 'incoming')).json().total).toBe(0);
  expect((await read(seller, 'incoming?status=pending')).json().items[0].id).toBe(id);
  expect((await read(seller, 'my')).statusCode).toBe(403);
  expect((await t.call('GET', `products/orders/${id}`)).statusCode).toBe(401);
});
