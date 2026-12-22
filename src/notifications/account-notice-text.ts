import type { Language } from '../common/i18n/language.js';
import { type ModerationNotice, moderationNoticeText } from './moderation-notice-text.js';
import type { Text } from './notification-text.js';
import { type OrderNotice, orderNoticeText } from './order-notice-text.js';
import { type SalonNotice, salonNoticeText } from './salon-notice-text.js';
import { type ServiceNotice, serviceNoticeText } from './service-notice-text.js';
import { type TimeOffNotice, timeOffNoticeText } from './time-off-notice-text.js';

export const MISSING = ['picture', 'services', 'hours', 'gallery'] as const;
export type Missing = (typeof MISSING)[number];
export type Notice =
  | { kind: 'welcome'; role: 'client' | 'hairdresser' | 'salon_owner' }
  | { kind: 'account_suspended'; days: number }
  | { kind: 'account_reactivated' }
  | ModerationNotice
  | OrderNotice
  | SalonNotice
  | ServiceNotice
  | TimeOffNotice
  | { kind: 'profile_incomplete'; missing: Missing[] };

const PARTS: Record<Language, Record<Missing, string>> = {
  fr: {
    picture: 'une photo de profil',
    services: 'vos prestations',
    hours: 'vos horaires',
    gallery: 'des photos de vos réalisations',
  },
  en: {
    picture: 'a profile picture',
    services: 'your services',
    hours: 'your working hours',
    gallery: 'photos of your work',
  },
};

const WELCOME = {
  fr: {
    client: 'Trouvez votre prochaine coiffure et réservez près de chez vous.',
    hairdresser: 'Complétez votre profil pour recevoir vos premières demandes.',
    salon_owner: 'Complétez la page de votre salon et invitez votre équipe.',
  },
  en: {
    client: 'Find your next hairstyle and book near you.',
    hairdresser: 'Complete your profile to receive your first requests.',
    salon_owner: 'Complete your salon page and invite your team.',
  },
};

export function noticeText(notice: Notice, language: Language): Text {
  const isFrench = language === 'fr';
  switch (notice.kind) {
    case 'welcome':
      return {
        title: isFrench ? 'Bienvenue sur Braidsbook' : 'Welcome to Braidsbook',
        body: WELCOME[language][notice.role],
      };
    case 'account_suspended':
      return isFrench
        ? {
            title: 'Votre compte est suspendu',
            body: `Plusieurs demandes de rendez-vous sont restées sans réponse. Votre compte est suspendu pendant ${notice.days} jours, puis il sera réactivé automatiquement.`,
          }
        : {
            title: 'Your account has been suspended',
            body: `Several appointment requests were left without an answer. Your account is suspended for ${notice.days} days, then it is reactivated automatically.`,
          };
    case 'account_reactivated':
      return isFrench
        ? {
            title: 'Votre compte est réactivé',
            body: 'Vous pouvez de nouveau recevoir des demandes. Pensez à répondre à chacune.',
          }
        : {
            title: 'Your account is active again',
            body: 'You can receive requests again. Remember to answer each one.',
          };
    case 'profile_incomplete': {
      const parts = notice.missing.map((part) => PARTS[language][part]);
      const list = new Intl.ListFormat(language, { type: 'conjunction' }).format(parts);
      return isFrench
        ? {
            title: 'Votre profil est presque prêt',
            body: `Ajoutez ${list} : un profil complet reçoit plus de demandes.`,
          }
        : {
            title: 'Your profile is almost ready',
            body: `Add ${list}: a complete profile gets more requests.`,
          };
    }
    case 'service_proposed':
    case 'service_approved':
    case 'service_rejected':
      return serviceNoticeText(notice, language);
    case 'time_off_requested':
    case 'time_off_added':
    case 'time_off_approved':
    case 'time_off_rejected':
      return timeOffNoticeText(notice, language);
    case 'moderation_account_suspended':
    case 'moderation_account_blocked':
    case 'moderation_account_restored':
    case 'moderation_account_over':
    case 'moderation_salon_suspended':
    case 'moderation_salon_closed':
    case 'moderation_salon_restored':
    case 'moderation_product_blocked':
    case 'moderation_product_restored':
      return moderationNoticeText(notice, language);
    case 'order_placed':
    case 'order_confirmed':
    case 'order_ready':
    case 'order_delivered':
    case 'order_received':
    case 'order_cancelled':
    case 'order_withdrawn':
      return orderNoticeText(notice, language);
    default:
      return salonNoticeText(notice, language);
  }
}
