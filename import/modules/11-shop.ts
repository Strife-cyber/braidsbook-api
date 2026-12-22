import { add, asDate, type Ctx, readAll, text } from '../lib.js';
import { CURRENCY, toMinorIn } from '../shared.js';
import { salonInfo } from './02-professionals.js';

// Old ids 1 to 7 are the new categories. 10 is scalp care; the others, and none, are "Autre".
const category = (old: number | null) => (old != null && old <= 7 ? old : old === 10 ? 3 : 7);

function sellerOf(ctx: Ctx, type: string, oldId: number | null | undefined): string | undefined {
  if (oldId == null) return undefined;
  if (type === 'salon') return salonInfo.get(oldId)?.ownerUserId;
  return ctx.ids.find(type === 'hairdresser' ? 'pro' : 'client', oldId);
}

/** The currency of each new user, from the country of their profile. */
function currencies(ctx: Ctx): Map<string, string> {
  return new Map(
    (ctx.batch.get('user_profiles') ?? []).map((p) => [
      p.user_id as string,
      CURRENCY[p.country_code as string] ?? 'CAD',
    ]),
  );
}

async function importProducts(ctx: Ctx) {
  const currency = currencies(ctx);
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM Product', 'Product');
  const sellers = new Map<number, string>();
  for (const p of rows) {
    const oldSeller = p.salon_id ?? p.hairdresser_id ?? p.client_id;
    const seller = sellerOf(ctx, p.seller_type, oldSeller);
    if (!seller || currency.get(seller) !== p.currency) {
      ctx.report.drop('Product', 'seller not imported, or priced in another currency than theirs');
      continue;
    }
    if (p.category_id == null || p.category_id > 7)
      ctx.report.guess('product without a category, or one that no longer exists: matched');
    sellers.set(p.id, seller);
    add(ctx, 'products', {
      id: ctx.ids.make('product', p.id, asDate(p.created_date)),
      seller_id: seller,
      category_id: category(p.category_id),
      name: text(p.name),
      description: text(p.description),
      price: toMinorIn(p.price, p.currency),
      stock_quantity: Math.max(0, p.stock_quantity ?? 0),
      status: p.status === 'removed' ? 'blocked' : p.status,
      created_at: asDate(p.created_date) ?? new Date(),
    });
    ctx.report.keep('Product');
  }

  const images = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ProductImage ORDER BY product_id, is_primary DESC, position, id',
    'ProductImage',
  );
  const position = new Map<string, number>();
  for (const i of images) {
    const productId = ctx.ids.find('product', i.product_id);
    const fileId = ctx.files.idFor(i.image_link);
    if (!productId || !fileId) {
      ctx.report.drop('ProductImage', 'its product was not imported');
      continue;
    }
    const at = position.get(productId) ?? 0;
    position.set(productId, at + 1);
    add(ctx, 'product_images', { product_id: productId, position: at, file_id: fileId });
    ctx.report.keep('ProductImage');
  }

  const favorites = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ProductFavorite',
    'ProductFavorite',
  );
  for (const f of favorites) {
    const productId = ctx.ids.find('product', f.product_id);
    const userId = ctx.ids.find('client', f.client_id);
    if (!productId || !userId) ctx.report.drop('ProductFavorite', 'product or client missing');
    else {
      add(ctx, 'product_favorites', { user_id: userId, product_id: productId });
      ctx.report.keep('ProductFavorite');
    }
  }
  return currency;
}

/** Returns "buyer:product" of delivered orders to their order: only those may be reviewed. */
async function importOrders(ctx: Ctx, currency: Map<string, string>) {
  const orders = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ProductOrder',
    'ProductOrder',
  );
  const items = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ProductOrderItem ORDER BY id',
    'ProductOrderItem',
  );
  const delivered = new Map<string, string>();
  for (const o of orders) {
    const buyer = ctx.ids.find('client', o.client_id);
    const seller = sellerOf(ctx, o.seller_type, o.seller_id);
    const lines = items.filter((i) => i.order_id === o.id);
    const missing = lines.some((i) => !ctx.ids.find('product', i.product_id));
    if (!buyer || !seller || !lines.length || missing) {
      ctx.report.drop('ProductOrder', 'buyer, seller or one of its products was not imported');
      ctx.report.drop('ProductOrderItem', 'its order was not imported', lines.length);
      continue;
    }
    const id = ctx.ids.make('order', o.id, asDate(o.created_at));
    add(ctx, 'orders', {
      id,
      buyer_id: buyer,
      seller_id: seller,
      fulfillment: o.delivery_method,
      delivery_place_id: null,
      note: text(o.client_note),
      status: o.status,
      created_at: asDate(o.created_at) ?? new Date(),
    });
    if (o.delivery_address)
      ctx.report.guess('delivery address is text without coordinates: not imported');
    ctx.report.keep('ProductOrder');
    const merged = new Map<string, Record<string, unknown>>();
    for (const i of lines) {
      const productId = ctx.ids.get('product', i.product_id);
      const known = merged.get(productId);
      if (known) known.quantity = (known.quantity as number) + i.quantity;
      else
        merged.set(productId, {
          order_id: id,
          product_id: productId,
          quantity: i.quantity,
          unit_price: toMinorIn(i.unit_price, currency.get(seller) ?? 'CAD'),
        });
      if (o.status === 'delivered') delivered.set(`${buyer}:${productId}`, id);
      ctx.report.keep('ProductOrderItem');
    }
    add(ctx, 'order_items', [...merged.values()]);
  }
  return delivered;
}

export async function importShop(ctx: Ctx) {
  const currency = await importProducts(ctx);
  const delivered = await importOrders(ctx, currency);
  const reviews = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ProductReview',
    'ProductReview',
  );
  for (const r of reviews) {
    const productId = ctx.ids.find('product', r.product_id);
    const orderId = delivered.get(`${ctx.ids.find('client', r.client_id)}:${productId}`);
    if (!productId || !orderId)
      ctx.report.drop('ProductReview', 'no delivered order of this product by this client');
    else {
      add(ctx, 'product_reviews', {
        order_id: orderId,
        product_id: productId,
        rating: r.rating,
        comment: text(r.comment),
        created_at: asDate(r.created_date) ?? new Date(),
      });
      ctx.report.keep('ProductReview');
    }
  }
}
