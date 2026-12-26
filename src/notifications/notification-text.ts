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
  // At a salon, whose owner can answer and suggest a time as well as the hairdresser.
  isSalon: boolean;
  // The list also shows these after the appointment.
  isPast: boolean;
  // Ended without an answer. The client hears it when the time is past, the hairdresser only when
  // the client chose somebody else meanwhile: nothing they are to blame for.
  isUnanswered: boolean;
};
export type Text = { title: string; body: string };
type Words = Facts & { what: string; other: string; proposed: string | undefined };

const LOCALES: Record<Language, string> = { fr: 'fr-FR', en: 'en-CA' };

function dateText(date: Date, timeZone: string, language: Language): string {
  const parts = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  const time = {
    hour: language === 'fr' ? '2-digit' : 'numeric',
    minute: '2-digit',
    timeZone,
  } as const;
  const locale = LOCALES[language];
  const day = new Intl.DateTimeFormat(locale, { ...parts, timeZone }).format(date);
  const hour = new Intl.DateTimeFormat(locale, time).format(date);
  // "10:00 am", because the dots of "a.m." look like the end of a sentence.
  return language === 'fr' ? `${day} à ${hour}` : `${day} at ${hour.replaceAll('.', '')}`;
}

// These show on a locked phone: first names only, never a price, a phone number or an address.
// Someone who only received an offer does not learn who the client is. A refusal or a cancellation
// does not say whose choice it was: it can also be the salon, or a new time left without an answer.
// Nor does a yes, or a new time, at a salon.
const texts: Record<Language, Record<NotificationKind, (words: Words) => Text>> = {
  fr: {
    appointment_requested: (w) => ({
      title: `${w.clientName} aimerait réserver avec vous`,
      body: `${w.what}. Répondez vite, ${w.clientName} attend.`,
    }),
    appointment_accepted: (w) =>
      w.isClient && !w.isSalon
        ? { title: `${w.hairdresserName} a dit oui !`, body: `${w.what}. C’est réservé.` }
        : { title: `C’est réservé avec ${w.other} !`, body: `${w.what}.` },
    appointment_refused: (w) => ({
      title: `Ça ne se fera pas avec ${w.other} cette fois`,
      body: w.isClient
        ? `${w.what}. On vous trouve quelqu’un d’autre ?`
        : `${w.what}.${w.isPast ? '' : ' Ce créneau est de nouveau libre.'}`,
    }),
    appointment_cancelled: (w) => {
      if (!w.isUnanswered) {
        return w.isClient
          ? {
              title: `Votre rendez-vous avec ${w.hairdresserName} est annulé`,
              body: `C’était pour ${w.what}. On trouve un autre moment ?`,
            }
          : {
              title: `Le rendez-vous avec ${w.clientName} est annulé`,
              body: `${w.what}.${w.isPast ? '' : ' Ce créneau est de nouveau libre.'}`,
            };
      }
      return w.isClient
        ? {
            title: `${w.hairdresserName} n’a pas répondu à temps`,
            body: `C’était pour ${w.what}. On vous trouve quelqu’un de libre ?`,
          }
        : {
            title: `${w.clientName} a choisi quelqu’un d’autre`,
            body: `${w.what}. La prochaine demande sera peut-être la bonne.`,
          };
    },
    appointment_reminder: (w) => {
      if (w.isPast) return { title: `Votre rendez-vous avec ${w.other}`, body: `${w.what}.` };
      return w.isClient
        ? {
            title: `Bientôt votre rendez-vous avec ${w.hairdresserName}`,
            body: `${w.what}. Vous allez être superbe !`,
          }
        : { title: `Bientôt : ${w.clientName}`, body: `${w.what}.` };
    },
    reschedule_proposed: (w) => {
      const about = w.proposed ? `Pour ${w.hairstyle} : ${w.proposed}.` : `Pour ${w.hairstyle}.`;
      if (!w.isClient) {
        return {
          title: `Un autre horaire a été proposé à ${w.clientName}`,
          body: w.proposed ? `${about} On vous dit dès que ${w.clientName} répond.` : about,
        };
      }
      return {
        title: w.isSalon
          ? `Un autre horaire avec ${w.hairdresserName} ?`
          : `${w.hairdresserName} propose un autre horaire`,
        body: w.proposed ? `${about} Ça vous va ?` : about,
      };
    },
    service_ended: (w) => ({
      title: `C’était comment avec ${w.hairdresserName} ?`,
      body: `Racontez-nous votre nouvelle tête : ${w.hairstyle}.`,
    }),
    offer_received: (w) => ({
      title: 'On cherche une coiffure près de chez vous',
      body: `${w.what}. Dites oui avant les autres.`,
    }),
    offer_accepted: (w) => ({
      title: 'Quelqu’un est libre pour vous !',
      body: `${w.what}. Jetez un œil et choisissez.`,
    }),
    offer_chosen: (w) => ({
      title: `${w.clientName} vous fait confiance !`,
      body: `${w.what}.`,
    }),
    search_closed: (w) =>
      w.isClient
        ? {
            title: 'On a cherché partout',
            body: `Personne d’autre n’est libre pour ${w.what}. Un autre moment pourrait marcher.`,
          }
        : {
            title: 'Cette demande est close',
            body: `${w.what}. La prochaine sera peut-être la vôtre.`,
          },
  },
  en: {
    appointment_requested: (w) => ({
      title: `${w.clientName} wants to book you`,
      body: `${w.what}. Answer soon, ${w.clientName} is waiting.`,
    }),
    appointment_accepted: (w) =>
      w.isClient && !w.isSalon
        ? { title: `${w.hairdresserName} said yes!`, body: `${w.what}. It’s in the books.` }
        : {
            title: w.isClient ? `You’re booked with ${w.other}!` : `It’s booked with ${w.other}!`,
            body: `${w.what}.`,
          },
    appointment_refused: (w) => ({
      title: `It won’t work out with ${w.other} this time`,
      body: w.isClient
        ? `${w.what}. Let’s find you someone else.`
        : `${w.what}.${w.isPast ? '' : ' That time is free again.'}`,
    }),
    appointment_cancelled: (w) => {
      if (!w.isUnanswered) {
        return w.isClient
          ? {
              title: `Your appointment with ${w.hairdresserName} is cancelled`,
              body: `It was for ${w.what}. Want to pick another time?`,
            }
          : {
              title: `The appointment with ${w.clientName} is cancelled`,
              body: `${w.what}.${w.isPast ? '' : ' That time is free again.'}`,
            };
      }
      return w.isClient
        ? {
            title: `${w.hairdresserName} didn’t answer in time`,
            body: `It was for ${w.what}. Let’s find you someone who’s free.`,
          }
        : {
            title: `${w.clientName} went with someone else`,
            body: `${w.what}. The next one could be yours.`,
          };
    },
    appointment_reminder: (w) => {
      if (w.isPast) return { title: `Your appointment with ${w.other}`, body: `${w.what}.` };
      return w.isClient
        ? {
            title: `Your appointment with ${w.hairdresserName} is coming up`,
            body: `${w.what}. You’re going to look great!`,
          }
        : { title: `Coming up: ${w.clientName}`, body: `${w.what}.` };
    },
    reschedule_proposed: (w) => {
      const about = w.proposed ? `${w.proposed} for ${w.hairstyle}.` : `For ${w.hairstyle}.`;
      if (!w.isClient) {
        return {
          title: `A new time was suggested to ${w.clientName}`,
          body: w.proposed ? `${about} We’ll tell you once ${w.clientName} answers.` : about,
        };
      }
      return {
        title: w.isSalon
          ? `A new time with ${w.hairdresserName}?`
          : `${w.hairdresserName} asks for a new time`,
        body: w.proposed ? `${about} Does that suit you?` : about,
      };
    },
    service_ended: (w) => ({
      title: `How was it with ${w.hairdresserName}?`,
      body: `Tell us about your new look: ${w.hairstyle}.`,
    }),
    offer_received: (w) => ({
      title: 'Someone near you needs a hairdresser',
      body: `${w.what}. Say yes before someone else does.`,
    }),
    offer_accepted: (w) => ({
      title: 'Someone’s free for you!',
      body: `${w.what}. Have a look and choose.`,
    }),
    offer_chosen: (w) => ({ title: `${w.clientName} picked you!`, body: `${w.what}.` }),
    search_closed: (w) =>
      w.isClient
        ? {
            title: 'We looked everywhere',
            body: `Nobody else is free for ${w.what}. Another time might just work.`,
          }
        : { title: 'This request is closed', body: `${w.what}. The next one could be yours.` },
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
