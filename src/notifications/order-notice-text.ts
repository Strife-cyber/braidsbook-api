import type { Language } from '../common/i18n/language.js';
import { formatMoney, type Money } from '../common/money/money.js';
import type { Text } from './notification-text.js';

export const ORDER_KINDS = [
  'order_placed',
  'order_confirmed',
  'order_ready',
  'order_delivered',
  'order_received',
  'order_cancelled',
  'order_withdrawn',
] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];
// `name` is the buyer for the seller, and the seller for the buyer.
export type OrderNotice = {
  kind: OrderKind;
  orderId: string;
  name: string;
  count: number;
  total: Money;
  isDelivery: boolean;
  reason: string;
  imageUrl: string | null;
};

// `content` is what was ordered: "2 articles, 25,00 €".
type Write = (name: string, content: string, isDelivery: boolean) => Text;

const TEXTS: Record<Language, Record<OrderKind, Write>> = {
  fr: {
    order_placed: (name, content, isDelivery) => ({
      title: `Nouvelle commande de ${name}`,
      body: `${content}, ${isDelivery ? 'à livrer' : 'à retirer'}. Confirmez-la ou refusez-la.`,
    }),
    order_confirmed: (name, content) => ({
      title: `${name} a confirmé votre commande`,
      body: `${content}. Nous vous dirons quand elle sera prête.`,
    }),
    order_ready: (name, content, isDelivery) => ({
      title: 'Votre commande est prête',
      body: isDelivery
        ? `${content}. ${name} va vous la livrer.`
        : `${content}. Vous pouvez la retirer chez ${name}.`,
    }),
    order_delivered: (name, content) => ({
      title: 'Votre commande a été remise',
      body: `${content}. Donnez votre avis sur les produits de ${name}.`,
    }),
    order_received: (name, content) => ({
      title: `${name} a bien reçu sa commande`,
      body: `${content}.`,
    }),
    order_cancelled: (name, content) => ({
      title: `${name} a annulé votre commande`,
      body: `${content}.`,
    }),
    order_withdrawn: (name, content) => ({
      title: `${name} a annulé sa commande`,
      body: `${content}. Les articles sont de nouveau en stock.`,
    }),
  },
  en: {
    order_placed: (name, content, isDelivery) => ({
      title: `New order from ${name}`,
      body: `${content}, for ${isDelivery ? 'delivery' : 'pickup'}. Confirm or decline it.`,
    }),
    order_confirmed: (name, content) => ({
      title: `${name} confirmed your order`,
      body: `${content}. We will tell you when it is ready.`,
    }),
    order_ready: (name, content, isDelivery) => ({
      title: 'Your order is ready',
      body: isDelivery
        ? `${content}. ${name} will deliver it to you.`
        : `${content}. You can pick it up from ${name}.`,
    }),
    order_delivered: (name, content) => ({
      title: 'Your order was handed over',
      body: `${content}. Tell others what you think of the products of ${name}.`,
    }),
    order_received: (name, content) => ({
      title: `${name} received their order`,
      body: `${content}.`,
    }),
    order_cancelled: (name, content) => ({
      title: `${name} cancelled your order`,
      body: `${content}.`,
    }),
    order_withdrawn: (name, content) => ({
      title: `${name} cancelled their order`,
      body: `${content}. The items are back in stock.`,
    }),
  },
};

export function orderNoticeText(notice: OrderNotice, language: Language): Text {
  const { count, total, reason } = notice;
  const unit = language === 'fr' ? 'article' : 'item';
  const content = `${count} ${unit}${count > 1 ? 's' : ''}, ${formatMoney(total, language)}`;
  const text = TEXTS[language][notice.kind](notice.name, content, notice.isDelivery);
  if (!reason) return text;
  const quote = language === 'fr' ? `« ${reason} »` : `“${reason}”`;
  return { ...text, body: `${quote} ${text.body}` };
}
