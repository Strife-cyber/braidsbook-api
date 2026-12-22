import type { Language } from '../common/i18n/language.js';
import type { Text } from './notification-text.js';

export const TIME_OFF_KINDS = [
  'time_off_requested',
  'time_off_added',
  'time_off_approved',
  'time_off_rejected',
] as const;
export type TimeOffKind = (typeof TIME_OFF_KINDS)[number];
// `name` is the member for the owner, and the salon for the member.
export type TimeOffNotice = {
  kind: TimeOffKind;
  name: string;
  fromDate: string;
  toDate: string;
  reason: string;
};

const LOCALES: Record<Language, string> = { fr: 'fr-FR', en: 'en-CA' };

function dates({ fromDate, toDate }: TimeOffNotice, language: Language): string {
  const format = new Intl.DateTimeFormat(LOCALES[language], { dateStyle: 'long', timeZone: 'UTC' });
  return format.formatRange(new Date(fromDate), new Date(toDate));
}

const TEXTS: Record<Language, Record<TimeOffKind, (name: string, when: string) => Text>> = {
  fr: {
    time_off_requested: (name, when) => ({
      title: `${name} demande un congé`,
      body: `${when}. Acceptez ou refusez la demande dans le planning du salon.`,
    }),
    time_off_added: (name, when) => ({
      title: `${name} a ajouté un congé pour vous`,
      body: `${when}. Les clients ne peuvent pas réserver avec vous ces jours-là.`,
    }),
    time_off_approved: (name, when) => ({
      title: `${name} a accepté votre congé`,
      body: `${when}. Les clients ne peuvent plus réserver avec vous ces jours-là.`,
    }),
    time_off_rejected: (name, when) => ({
      title: `${name} a refusé votre congé`,
      body: `${when}. Vous restez disponible à la réservation.`,
    }),
  },
  en: {
    time_off_requested: (name, when) => ({
      title: `${name} asks for time off`,
      body: `${when}. Approve or decline it in the salon schedule.`,
    }),
    time_off_added: (name, when) => ({
      title: `${name} added time off for you`,
      body: `${when}. Clients cannot book with you on those days.`,
    }),
    time_off_approved: (name, when) => ({
      title: `${name} approved your time off`,
      body: `${when}. Clients can no longer book with you on those days.`,
    }),
    time_off_rejected: (name, when) => ({
      title: `${name} declined your time off`,
      body: `${when}. Clients can still book with you.`,
    }),
  },
};

export function timeOffNoticeText(notice: TimeOffNotice, language: Language): Text {
  const text = TEXTS[language][notice.kind](notice.name, dates(notice, language));
  return notice.reason ? { ...text, body: `${text.body} « ${notice.reason} »` } : text;
}
