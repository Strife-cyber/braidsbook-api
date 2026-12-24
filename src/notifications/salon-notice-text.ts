import type { Language } from '../common/i18n/language.js';
import type { Text } from './notification-text.js';

export const SALON_KINDS = [
  'salon_invited',
  'salon_invitation_accepted',
  'salon_invitation_declined',
  'salon_account_created',
  'salon_member_approved',
  'salon_member_suspended',
  'salon_member_reactivated',
  'salon_member_removed',
  'salon_member_left',
  'salon_schedule_changed',
  'salon_review_replied',
] as const;
type SalonKind = (typeof SALON_KINDS)[number];
// `name` is the salon for a member or a client, and the member for the owner of the salon.
export type SalonNotice = { kind: SalonKind; name: string };

const TEXTS: Record<Language, Record<SalonKind, (name: string) => Text>> = {
  fr: {
    salon_invited: (name) => ({
      title: `${name} vous invite dans son équipe`,
      body: 'Ouvrez vos invitations pour accepter ou refuser.',
    }),
    salon_invitation_accepted: (name) => ({
      title: `${name} a accepté votre invitation`,
      body: 'Votre équipe s’agrandit : les clients peuvent déjà réserver.',
    }),
    salon_invitation_declined: (name) => ({
      title: `${name} a refusé votre invitation`,
      body: 'Vous pouvez inviter quelqu’un d’autre depuis la page de votre équipe.',
    }),
    salon_account_created: (name) => ({
      title: `${name} vous a créé un compte Braidsbook`,
      body: 'Pour vous connecter, choisissez « Mot de passe oublié » dans l’application, entrez cette adresse e-mail, puis créez votre mot de passe avec le code reçu.',
    }),
    salon_member_approved: (name) => ({
      title: `Bienvenue chez ${name}`,
      body: 'Vous faites partie de l’équipe. Les clients peuvent réserver avec vous au salon.',
    }),
    salon_member_suspended: (name) => ({
      title: `Votre place chez ${name} est suspendue`,
      body: 'Les clients ne peuvent plus réserver avec vous au salon. Vos rendez-vous déjà pris sont maintenus.',
    }),
    salon_member_reactivated: (name) => ({
      title: `De retour chez ${name}`,
      body: 'Les clients peuvent de nouveau réserver avec vous au salon.',
    }),
    salon_member_removed: (name) => ({
      title: `Vous ne faites plus partie de ${name}`,
      body: 'Vos rendez-vous à venir dans ce salon sont annulés. Vous pouvez recevoir des clients à votre compte.',
    }),
    salon_member_left: (name) => ({
      title: `${name} a quitté votre salon`,
      body: 'Ses rendez-vous à venir au salon sont annulés et les clients sont prévenus.',
    }),
    salon_schedule_changed: (name) => ({
      title: `${name} a modifié vos horaires`,
      body: 'Ouvrez votre planning pour voir vos nouveaux horaires.',
    }),
    salon_review_replied: (name) => ({
      title: `${name} a répondu à votre avis`,
      body: 'Ouvrez la page du salon pour lire la réponse.',
    }),
  },
  en: {
    salon_invited: (name) => ({
      title: `${name} invites you to join their team`,
      body: 'Open your invitations to accept or decline.',
    }),
    salon_invitation_accepted: (name) => ({
      title: `${name} accepted your invitation`,
      body: 'They are in your team now, and clients can book them.',
    }),
    salon_invitation_declined: (name) => ({
      title: `${name} declined your invitation`,
      body: 'You can invite someone else from your team page.',
    }),
    salon_account_created: (name) => ({
      title: `${name} created a Braidsbook account for you`,
      body: 'To sign in, choose “Forgot password” in the app, enter this email address, then create your password with the code you receive.',
    }),
    salon_member_approved: (name) => ({
      title: `Welcome to ${name}`,
      body: 'You are part of the team. Clients can book with you at the salon.',
    }),
    salon_member_suspended: (name) => ({
      title: `Your place at ${name} is suspended`,
      body: 'Clients can no longer book with you at the salon. Appointments already made are kept.',
    }),
    salon_member_reactivated: (name) => ({
      title: `Back at ${name}`,
      body: 'Clients can book with you at the salon again.',
    }),
    salon_member_removed: (name) => ({
      title: `You are no longer part of ${name}`,
      body: 'Your upcoming appointments at this salon are cancelled. You can take clients on your own.',
    }),
    salon_member_left: (name) => ({
      title: `${name} left your salon`,
      body: 'Their upcoming appointments at the salon are cancelled and the clients are told.',
    }),
    salon_schedule_changed: (name) => ({
      title: `${name} changed your working hours`,
      body: 'Open your schedule to see your new hours.',
    }),
    salon_review_replied: (name) => ({
      title: `${name} replied to your review`,
      body: 'Open the page of the salon to read the reply.',
    }),
  },
};

export const salonNoticeText = ({ kind, name }: SalonNotice, language: Language): Text =>
  TEXTS[language][kind](name);
