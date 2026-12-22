import type { Language } from '../common/i18n/language.js';
import type { notificationKind } from '../db/schema/index.js';

export type NotificationKind = (typeof notificationKind.enumValues)[number];

export type Facts = {
  isClient: boolean;
  clientName: string;
  hairdresserName: string;
  hairstyle: string;
  startsAt: Date;
  proposedStartsAt: Date | null;
  timezone: string;
  // Closed by the system because nobody answered in time.
  isUnanswered: boolean;
};
export type Text = { title: string; body: string };
type Words = Facts & { what: string; other: string; proposed: string | undefined };

const LOCALES: Record<Language, string> = { fr: 'fr-FR', en: 'en-CA' };

function dateText(date: Date, timeZone: string, language: Language): string {
  const parts = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  const time = { hour: '2-digit', minute: '2-digit', timeZone } as const;
  const locale = LOCALES[language];
  const day = new Intl.DateTimeFormat(locale, { ...parts, timeZone }).format(date);
  const hour = new Intl.DateTimeFormat(locale, time).format(date);
  return language === 'fr' ? `${day} à ${hour}` : `${day} at ${hour}`;
}

// These show on a locked phone: first names only, never a price, a phone number or an address.
// Someone who only received an offer does not learn who the client is.
const texts: Record<Language, Record<NotificationKind, (words: Words) => Text>> = {
  fr: {
    appointment_requested: (w) => ({
      title: 'Nouvelle demande de rendez-vous',
      body: `${w.clientName} : ${w.what}. Répondez vite pour ne pas perdre la demande.`,
    }),
    appointment_accepted: (w) => ({
      title: 'Rendez-vous confirmé',
      body: `${w.what}, avec ${w.other}.`,
    }),
    appointment_refused: (w) => ({
      title: 'Rendez-vous non confirmé',
      body: `${w.what}, avec ${w.other}, n’aura pas lieu.`,
    }),
    appointment_cancelled: (w) => {
      if (!w.isUnanswered) {
        return { title: 'Rendez-vous annulé', body: `${w.what}, avec ${w.other}.` };
      }
      return w.isClient
        ? {
            title: 'Demande sans réponse',
            body: `${w.hairdresserName} n’a pas répondu à temps : ${w.what}. Vous pouvez choisir quelqu’un d’autre.`,
          }
        : {
            title: 'Demande perdue',
            body: `Restée sans réponse : ${w.what}, pour ${w.clientName}. Répondez plus vite pour éviter une suspension.`,
          };
    },
    appointment_reminder: (w) => ({
      title: 'Rappel de rendez-vous',
      body: `${w.what}, avec ${w.other}.`,
    }),
    reschedule_proposed: (w) => ({
      title: 'Nouvel horaire proposé',
      body: w.proposed
        ? `${w.hairdresserName} propose ${w.proposed} pour ${w.hairstyle}. Votre réponse est attendue.`
        : `${w.hairdresserName} a proposé un autre horaire pour ${w.hairstyle}.`,
    }),
    service_ended: (w) => ({
      title: 'Votre avis compte',
      body: `${w.hairstyle} avec ${w.hairdresserName} : comment cela s’est-il passé ?`,
    }),
    offer_received: (w) => ({
      title: 'Une demande près de chez vous',
      body: `${w.what}. Acceptez avant les autres.`,
    }),
    offer_accepted: (w) => ({
      title: 'Quelqu’un est disponible',
      body: `Une réponse positive pour ${w.what}. Consultez et choisissez.`,
    }),
    offer_chosen: (w) => ({
      title: 'Rendez-vous confirmé',
      body: `${w.clientName} vous a choisi : ${w.what}.`,
    }),
    search_closed: (w) =>
      w.isClient
        ? {
            title: 'Recherche terminée',
            body: `Nous n’avons trouvé personne d’autre pour ${w.what}.`,
          }
        : { title: 'Demande clôturée', body: `${w.what} : cette demande n’est plus disponible.` },
  },
  en: {
    appointment_requested: (w) => ({
      title: 'New appointment request',
      body: `${w.clientName}: ${w.what}. Answer soon so you do not lose it.`,
    }),
    appointment_accepted: (w) => ({
      title: 'Appointment confirmed',
      body: `${w.what}, with ${w.other}.`,
    }),
    appointment_refused: (w) => ({
      title: 'Appointment not confirmed',
      body: `${w.what}, with ${w.other}, will not take place.`,
    }),
    appointment_cancelled: (w) => {
      if (!w.isUnanswered) {
        return { title: 'Appointment cancelled', body: `${w.what}, with ${w.other}.` };
      }
      return w.isClient
        ? {
            title: 'No answer to your request',
            body: `${w.hairdresserName} did not answer in time: ${w.what}. You can choose someone else.`,
          }
        : {
            title: 'Request lost',
            body: `Left without an answer: ${w.what}, for ${w.clientName}. Answer sooner to avoid a suspension.`,
          };
    },
    appointment_reminder: (w) => ({
      title: 'Appointment reminder',
      body: `${w.what}, with ${w.other}.`,
    }),
    reschedule_proposed: (w) => ({
      title: 'New time proposed',
      body: w.proposed
        ? `${w.hairdresserName} proposes ${w.proposed} for ${w.hairstyle}. They are waiting for your answer.`
        : `${w.hairdresserName} proposed another time for ${w.hairstyle}.`,
    }),
    service_ended: (w) => ({
      title: 'How did it go?',
      body: `Tell us about ${w.hairstyle} with ${w.hairdresserName}.`,
    }),
    offer_received: (w) => ({
      title: 'A request near you',
      body: `${w.what}. Accept it before someone else does.`,
    }),
    offer_accepted: (w) => ({
      title: 'Someone is available',
      body: `A positive answer for ${w.what}. Have a look and choose.`,
    }),
    offer_chosen: (w) => ({
      title: 'Appointment confirmed',
      body: `${w.clientName} chose you: ${w.what}.`,
    }),
    search_closed: (w) =>
      w.isClient
        ? { title: 'Search finished', body: `We found nobody else for ${w.what}.` }
        : { title: 'Request closed', body: `${w.what}: this request is no longer available.` },
  },
};

export function notificationText(kind: NotificationKind, language: Language, facts: Facts): Text {
  const { startsAt, proposedStartsAt, timezone } = facts;
  return texts[language][kind]({
    ...facts,
    what: `${facts.hairstyle}, ${dateText(startsAt, timezone, language)}`,
    other: facts.isClient ? facts.hairdresserName : facts.clientName,
    proposed: proposedStartsAt ? dateText(proposedStartsAt, timezone, language) : undefined,
  });
}
