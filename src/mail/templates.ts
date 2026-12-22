import type { Language } from '../common/i18n/language.js';

export type MailContent = { subject: string; text: string; html: string };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

type CodeMail = { firstName: string; code: string; minutes: number };

const copy = {
  fr: {
    verification: {
      subject: 'Confirmez votre adresse e-mail',
      intro: (p: CodeMail) =>
        `Bonjour ${p.firstName}, voici votre code de confirmation Braidsbook :`,
      outro: (p: CodeMail) => `Ce code expire dans ${p.minutes} minutes.`,
    },
    passwordReset: {
      subject: 'Réinitialisation de votre mot de passe',
      intro: (p: CodeMail) =>
        `Bonjour ${p.firstName}, voici votre code pour réinitialiser votre mot de passe Braidsbook :`,
      outro: (p: CodeMail) =>
        `Ce code expire dans ${p.minutes} minutes. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
    },
  },
  en: {
    verification: {
      subject: 'Confirm your email address',
      intro: (p: CodeMail) => `Hello ${p.firstName}, here is your Braidsbook confirmation code:`,
      outro: (p: CodeMail) => `This code expires in ${p.minutes} minutes.`,
    },
    passwordReset: {
      subject: 'Reset your password',
      intro: (p: CodeMail) =>
        `Hello ${p.firstName}, here is your code to reset your Braidsbook password:`,
      outro: (p: CodeMail) =>
        `This code expires in ${p.minutes} minutes. If you did not ask for it, ignore this message.`,
    },
  },
} satisfies Record<Language, Record<'verification' | 'passwordReset', unknown>>;

function codeMail(
  kind: 'verification' | 'passwordReset',
  language: Language,
  p: CodeMail,
): MailContent {
  const text = copy[language][kind];
  return {
    subject: text.subject,
    text: `${text.intro(p)}\n\n${p.code}\n\n${text.outro(p)}`,
    html: `<p>${escapeHtml(text.intro(p))}</p><p style="font-size:28px;letter-spacing:6px"><strong>${escapeHtml(p.code)}</strong></p><p>${escapeHtml(text.outro(p))}</p>`,
  };
}

export const verificationEmail = (language: Language, p: CodeMail) =>
  codeMail('verification', language, p);
export const passwordResetEmail = (language: Language, p: CodeMail) =>
  codeMail('passwordReset', language, p);

export function accountDeletedEmail(language: Language, firstName: string): MailContent {
  const subject =
    language === 'fr' ? 'Votre compte a été supprimé' : 'Your account has been deleted';
  const text =
    language === 'fr'
      ? `Bonjour ${firstName}, votre compte Braidsbook a été supprimé et vos informations personnelles effacées. Merci d’avoir utilisé Braidsbook.`
      : `Hello ${firstName}, your Braidsbook account has been deleted and your personal information erased. Thank you for using Braidsbook.`;
  return { subject, text, html: `<p>${escapeHtml(text)}</p>` };
}

export function unansweredSuspensionEmail(
  language: Language,
  firstName: string,
  days: number,
): MailContent {
  const subject =
    language === 'fr' ? 'Votre compte est suspendu' : 'Your account has been suspended';
  const text =
    language === 'fr'
      ? `Bonjour ${firstName}, plusieurs demandes de rendez-vous sont restées sans réponse. Votre compte Braidsbook est suspendu pendant ${days} jours, puis il sera réactivé automatiquement.`
      : `Hello ${firstName}, several appointment requests were left without an answer. Your Braidsbook account is suspended for ${days} days, then it is reactivated automatically.`;
  return { subject, text, html: `<p>${escapeHtml(text)}</p>` };
}

export function notificationEmail(
  language: Language,
  firstName: string,
  { title, body }: { title: string; body: string },
): MailContent {
  const [hello, more] =
    language === 'fr'
      ? [`Bonjour ${firstName},`, 'Ouvrez l’application Braidsbook pour voir les détails.']
      : [`Hello ${firstName},`, 'Open the Braidsbook app to see the details.'];
  const lines = [hello, body, more];
  return {
    subject: title,
    text: lines.join('\n\n'),
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join(''),
  };
}
