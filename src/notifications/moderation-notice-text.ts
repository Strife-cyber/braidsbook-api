import type { Language } from '../common/i18n/language.js';
import type { Text } from './notification-text.js';

export const MODERATION_KINDS = [
  'moderation_account_suspended',
  'moderation_account_blocked',
  'moderation_account_restored',
  // The end of a suspension, planned when it starts.
  'moderation_account_over',
  'moderation_salon_suspended',
  'moderation_salon_closed',
  'moderation_salon_restored',
  'moderation_product_blocked',
  'moderation_product_restored',
] as const;
type ModerationKind = (typeof MODERATION_KINDS)[number];
// What an administrator decided. `name` is the salon or the product, and empty for an account.
export type ModerationNotice = {
  kind: ModerationKind;
  name: string;
  reason: string;
  days: number | null;
};

const RESTORED = {
  fr: { title: 'Votre compte est réactivé', body: 'Vous pouvez de nouveau utiliser Braidsbook.' },
  en: { title: 'Your account is active again', body: 'You can use Braidsbook again.' },
};

const TEXTS: Record<Language, Record<ModerationKind, (notice: ModerationNotice) => Text>> = {
  fr: {
    moderation_account_suspended: ({ days }) => ({
      title: 'Votre compte est suspendu',
      body: days
        ? `Il sera réactivé automatiquement dans ${days} jour${days > 1 ? 's' : ''}.`
        : 'Contactez l’équipe Braidsbook pour en savoir plus.',
    }),
    moderation_account_blocked: () => ({
      title: 'Votre compte est bloqué',
      body: 'Contactez l’équipe Braidsbook si vous pensez que c’est une erreur.',
    }),
    moderation_account_restored: () => RESTORED.fr,
    moderation_account_over: () => RESTORED.fr,
    moderation_salon_suspended: ({ name }) => ({
      title: `${name} est suspendu`,
      body: 'Les clients ne voient plus votre salon. Les rendez-vous déjà pris sont maintenus.',
    }),
    moderation_salon_closed: ({ name }) => ({
      title: `${name} est fermé sur Braidsbook`,
      body: 'Les clients ne voient plus votre salon. Les rendez-vous déjà pris sont maintenus.',
    }),
    moderation_salon_restored: ({ name }) => ({
      title: `${name} est de nouveau en ligne`,
      body: 'Les clients peuvent de nouveau voir votre salon et réserver.',
    }),
    moderation_product_blocked: ({ name }) => ({
      title: `« ${name} » a été retiré de la vente`,
      body: 'L’équipe Braidsbook a bloqué ce produit.',
    }),
    moderation_product_restored: ({ name }) => ({
      title: `« ${name} » est de nouveau en vente`,
      body: 'Les clients peuvent de nouveau le commander.',
    }),
  },
  en: {
    moderation_account_suspended: ({ days }) => ({
      title: 'Your account has been suspended',
      body: days
        ? `It is reactivated automatically in ${days} day${days > 1 ? 's' : ''}.`
        : 'Contact the Braidsbook team to know more.',
    }),
    moderation_account_blocked: () => ({
      title: 'Your account has been blocked',
      body: 'Contact the Braidsbook team if you think this is a mistake.',
    }),
    moderation_account_restored: () => RESTORED.en,
    moderation_account_over: () => RESTORED.en,
    moderation_salon_suspended: ({ name }) => ({
      title: `${name} has been suspended`,
      body: 'Clients no longer see your salon. Appointments already made are kept.',
    }),
    moderation_salon_closed: ({ name }) => ({
      title: `${name} is closed on Braidsbook`,
      body: 'Clients no longer see your salon. Appointments already made are kept.',
    }),
    moderation_salon_restored: ({ name }) => ({
      title: `${name} is online again`,
      body: 'Clients can see your salon and book again.',
    }),
    moderation_product_blocked: ({ name }) => ({
      title: `“${name}” was taken off sale`,
      body: 'The Braidsbook team blocked this product.',
    }),
    moderation_product_restored: ({ name }) => ({
      title: `“${name}” is on sale again`,
      body: 'Clients can order it again.',
    }),
  },
};

export function moderationNoticeText(notice: ModerationNotice, language: Language): Text {
  const text = TEXTS[language][notice.kind](notice);
  if (!notice.reason) return text;
  const quote = language === 'fr' ? `« ${notice.reason} »` : `“${notice.reason}”`;
  return { ...text, body: `${quote} ${text.body}` };
}
