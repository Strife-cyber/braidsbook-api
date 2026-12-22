import type { Language } from '../common/i18n/language.js';
import type { Text } from './notification-text.js';

export const SERVICE_KINDS = ['service_proposed', 'service_approved', 'service_rejected'] as const;
type ServiceKind = (typeof SERVICE_KINDS)[number];
// `name` is the hairdresser for the owner, and the salon for the hairdresser.
export type ServiceNotice = { kind: ServiceKind; name: string; service: string; reason: string };

const TEXTS: Record<Language, Record<ServiceKind, (name: string, service: string) => Text>> = {
  fr: {
    service_proposed: (name, service) => ({
      title: `${name} propose « ${service} »`,
      body: 'Vérifiez le prix et la durée, puis acceptez ou refusez.',
    }),
    service_approved: (name, service) => ({
      title: `${name} a accepté « ${service} »`,
      body: 'Ouvrez vos prestations pour voir le prix et la durée retenus.',
    }),
    service_rejected: (name, service) => ({
      title: `${name} a refusé « ${service} »`,
      body: 'Vous pouvez faire une autre proposition.',
    }),
  },
  en: {
    service_proposed: (name, service) => ({
      title: `${name} proposes “${service}”`,
      body: 'Check the price and the duration, then approve or decline.',
    }),
    service_approved: (name, service) => ({
      title: `${name} approved “${service}”`,
      body: 'Open your services to see the final price and duration.',
    }),
    service_rejected: (name, service) => ({
      title: `${name} declined “${service}”`,
      body: 'You can make another proposal.',
    }),
  },
};

export function serviceNoticeText(notice: ServiceNotice, language: Language): Text {
  const text = TEXTS[language][notice.kind](notice.name, notice.service);
  if (!notice.reason) return text;
  const quote = language === 'fr' ? `« ${notice.reason} »` : `“${notice.reason}”`;
  return { ...text, body: `${quote} ${text.body}` };
}
