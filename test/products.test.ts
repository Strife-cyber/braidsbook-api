import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
const CARE = 9101;
const TOOLS = 9102;
beforeAll(async () => {
  t = await startTestApp();
  await t.sql`INSERT INTO product_categories (id, name) VALUES (${CARE}, 'Soins P'), (${TOOLS}, 'Outils P')`;
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const seller = async (role: As['role'] = 'client'): Promise<As> => ({
  userId: await t.fixtures.user(role, 'Awa', 'Ba'),
  role,
});
const body = (over: object = {}) => ({
  name: 'Shea butter',
  price: EUR(1250),
  categoryId: CARE,
  stockQuantity: 3,
  ...over,
});
const create = async (as: As, over: object = {}) =>
  (await t.call('POST', 'products', as, body(over))).json();
const idsOf = (res: { json(): { items: { id: string }[] } }) =>
  res.json().items.map((item) => item.id);

async function upload(as: As): Promise<string> {
  const type = 'image/webp';
  const started = await t.call('POST', 'files/uploads', as, { mimeType: type, sizeBytes: 5 });
  const { fileId, uploadUrl } = started.json();
  await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': type } });
  return fileId;
}

test('a product is put on sale with its pictures, and changed', async () => {
  const as = await seller();
  const [front, back] = [await upload(as), await upload(as)];
  const res = await t.call('POST', 'products', as, body({ imageFileIds: [front, back] }));
  expect(res.statusCode).toBe(201);
  const product = res.json();
  expect(product).toEqual({
    id: expect.any(String),
    name: 'Shea butter',
    description: '',
    price: EUR(1250),
    stockQuantity: 3,
    status: 'active',
    category: { id: CARE, name: 'Soins P' },
    images: [
      { id: front, url: expect.any(String) },
      { id: back, url: expect.any(String) },
    ],
    seller: { id: as.userId, type: 'client', name: 'Awa Ba', avatarUrl: null, salonId: null },
    rating: { average: null, count: 0 },
    createdAt: expect.any(String),
  });
  expect((await t.get(`products/${product.id}`)).json()).toEqual(product);

  // The other picture becomes the main one, and the first is let go.
  const changed = await t.call('PUT', `products/${product.id}`, as, {
    price: EUR(990),
    imageFileIds: [back],
  });
  expect(changed.json()).toMatchObject({
    name: 'Shea butter',
    price: EUR(990),
    images: [{ id: back }],
  });
  const [released] = await t.sql`SELECT count(*)::int AS n FROM pgboss.job
    WHERE data->>'fileId' = ${front} AND start_after <= now()`;
  expect(released?.n).toBeGreaterThan(0);
  expect((await t.call('PUT', `products/${product.id}`, as, {})).statusCode).toBe(200);
});

test('a product needs a known category, the currency of the country and own pictures', async () => {
  const as = await seller();
  const code = async (over: object) => (await create(as, over)).code;
  expect(await code({ categoryId: 9199 })).toBe('product.unknown_category');
  expect(await code({ price: { amount: 100, currency: 'CAD' } })).toBe(
    'registration.currency_mismatch',
  );
  expect(await code({ price: EUR(0) })).toBe('common.validation_failed');
  expect(await code({ stockQuantity: -1 })).toBe('common.validation_failed');
  expect(await code({ imageFileIds: [await upload(await seller())] })).toBe('common.not_found');
  expect((await t.call('POST', 'products', undefined, body())).statusCode).toBe(401);
  const admin: As = { userId: await t.fixtures.user('admin'), role: 'admin' };
  expect((await t.call('POST', 'products', admin, body())).statusCode).toBe(403);
});

test('only the seller changes a product, and a block stays', async () => {
  const [as, other] = [await seller('hairdresser'), await seller()];
  const { id } = await create(as);
  for (const [method, path] of [
    ['PUT', ''],
    ['POST', '/archive'],
    ['POST', '/restore'],
    ['DELETE', ''],
  ] as const) {
    const res = await t.call(
      method,
      `products/${id}${path}`,
      other,
      method === 'PUT' ? {} : undefined,
    );
    expect(res.statusCode).toBe(404);
  }
  expect((await t.call('POST', `products/${id}/archive`, as)).json().status).toBe('archived');
  expect((await t.get(`products/${id}`)).statusCode).toBe(404);
  const mine = (query: string) => t.call('GET', `products/my-products?${query}`, as);
  expect(idsOf(await mine('status=archived'))).toEqual([id]);
  expect(idsOf(await mine('status=active'))).toEqual([]);
  expect((await t.call('POST', `products/${id}/restore`, as)).json().status).toBe('active');
  await t.sql`UPDATE products SET status = 'blocked' WHERE id = ${id}`;
  expect((await t.call('POST', `products/${id}/restore`, as)).json().code).toBe('product.blocked');
  expect(idsOf(await mine(''))).toEqual([id]);
});

test('a product is deleted, unless it was ordered', async () => {
  const [as, buyer] = [await seller(), await seller()];
  const [kept, gone] = [await create(as), await create(as)];
  const orderId = uuidv7();
  await t.sql`INSERT INTO orders (id, buyer_id, seller_id, fulfillment)
    VALUES (${orderId}, ${buyer.userId}, ${as.userId}, 'pickup')`;
  await t.sql`INSERT INTO order_items (order_id, product_id, quantity, unit_price)
    VALUES (${orderId}, ${kept.id}, 1, 1250)`;
  const remove = (id: string) => t.call('DELETE', `products/${id}`, as);
  expect((await remove(kept.id)).json().code).toBe('product.already_ordered');
  expect((await remove(gone.id)).statusCode).toBe(204);
  expect((await remove(gone.id)).statusCode).toBe(404);
});

test('the list is searched, filtered and sorted', async () => {
  const as = await seller();
  const make = (name: string, amount: number, categoryId = CARE) =>
    create(as, { name, price: EUR(amount), categoryId, description: '100% natural' });
  const [oil, comb, cream] = [
    await make('Zorro oil', 500),
    await make('Zorro comb', 900, TOOLS),
    await make('Zorro cream', 700),
  ];
  const ids = async (query: string) =>
    idsOf(await t.get(`products?sellerId=${as.userId}&${query}`));
  expect(await ids('')).toEqual([cream.id, comb.id, oil.id]);
  expect(await ids('countryCode=fr&sort=cheapest')).toEqual([oil.id, cream.id, comb.id]);
  expect(await ids('countryCode=FR&sort=priciest&limit=1')).toEqual([comb.id]);
  expect(await ids('countryCode=FR&minPrice=600&maxPrice=800')).toEqual([cream.id]);
  expect(await ids('countryCode=CM')).toEqual([]);
  expect(await ids(`categoryId=${TOOLS}`)).toEqual([comb.id]);
  expect(await ids('search=zorro%20OIL')).toEqual([oil.id]);
  expect(await ids('search=100%25%20nat')).toHaveLength(3);
  expect((await t.get('products?sort=cheapest')).statusCode).toBe(422);
  const names = (await t.get('products/categories')).json();
  expect(names).toContainEqual({ id: TOOLS, name: 'Outils P' });
  expect(names).toContainEqual({ id: 7, name: 'Autre' });
});

test('an owner sells in the name of the salon, while the salon is open', async () => {
  const salon = await t.fixtures.salon({ name: 'Chez Boutique' });
  const { id } = await create({ userId: salon.ownerId, role: 'salon_owner' });
  expect((await t.get(`products/${id}`)).json().seller).toMatchObject({
    type: 'salon',
    name: 'Chez Boutique',
    salonId: salon.id,
  });
  await t.sql`UPDATE salons SET status = 'closed' WHERE id = ${salon.id}`;
  expect((await t.get(`products/${id}`)).statusCode).toBe(404);
  const as = await seller();
  const own = await create(as);
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${as.userId}`;
  expect(idsOf(await t.get(`products?sellerId=${as.userId}`))).toEqual([]);
  expect((await t.get(`products/${own.id}`)).statusCode).toBe(404);
});
