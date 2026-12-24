import type { Language } from '../common/i18n/language.js';

export type MailContent = { subject: string; text: string; html: string };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Tables and inline styles, because mail programs ignore most of CSS. `blocks` is HTML.
function layout(language: Language, title: string, blocks: string[], imageUrl?: string | null) {
  const picture = imageUrl?.startsWith('https://')
    ? `<tr><td><img src="${escapeHtml(imageUrl)}" alt="" width="480" style="display:block;width:100%;max-height:320px;object-fit:cover"></td></tr>`
    : '';
  const cell = 'style="padding:0 24px 16px;font-size:16px;line-height:24px;color:#3b2f2a"';
  const rows = blocks.map((block) => `<tr><td ${cell}>${block}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#f6e7d6;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="padding:20px 24px;font-size:18px;font-weight:bold;color:#bc6c25">Braidsbook</td></tr>${picture}
<tr><td style="padding:24px 24px 16px;font-size:22px;font-weight:bold;color:#3b2f2a">${escapeHtml(title)}</td></tr>
${rows}</table></td></tr></table></body></html>`;
}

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
    html: layout(language, text.subject, [
      escapeHtml(text.intro(p)),
      `<strong style="font-size:28px;letter-spacing:6px">${escapeHtml(p.code)}</strong>`,
      escapeHtml(text.outro(p)),
    ]),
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
  return { subject, text, html: layout(language, subject, [escapeHtml(text)]) };
}

export function notificationEmail(
  language: Language,
  firstName: string,
  { title, body, imageUrl }: { title: string; body: string; imageUrl: string | null },
): MailContent {
  const lines =
    language === 'fr'
      ? [`Bonjour ${firstName},`, body, 'Ouvrez l’application Braidsbook pour en savoir plus.']
      : [`Hello ${firstName},`, body, 'Open the Braidsbook app to know more.'];
  return {
    subject: title,
    text: lines.join('\n\n'),
    html: layout(language, title, lines.map(escapeHtml), imageUrl),
  };
}

type TeamInvitation = { salon: string; code: string; link: string | null; days: number };

const invitationCopy = {
  fr: (p: TeamInvitation) => ({
    subject: `${p.salon} vous invite dans son équipe`,
    intro: `Bonjour, ${p.salon} vous garde une place dans son équipe sur Braidsbook. Installez l’application Braidsbook Pro sur votre téléphone, puis rejoignez l’équipe :`,
    join: 'Rejoindre l’équipe',
    code: 'Ou touchez « Mon salon m’a invité » dans l’application, et tapez ce code :',
    outro: `L’invitation est valable ${p.days} jours. Vous ne l’attendiez pas ? Ignorez simplement ce message.`,
  }),
  en: (p: TeamInvitation) => ({
    subject: `${p.salon} invites you to their team`,
    intro: `Hello! ${p.salon} is keeping a spot for you in their team on Braidsbook. Install the Braidsbook Pro app on your phone, then join them:`,
    join: 'Join the team',
    code: 'Or tap “My salon invited me” in the app, and type this code:',
    outro: `The invitation works for ${p.days} days. Not expecting it? Just ignore this message.`,
  }),
} satisfies Record<Language, unknown>;

export function teamInvitationEmail(language: Language, p: TeamInvitation): MailContent {
  const text = invitationCopy[language](p);
  const button = p.link
    ? [
        `<a href="${escapeHtml(p.link)}" style="display:inline-block;padding:14px 28px;border-radius:28px;background:#a55f21;color:#ffffff;font-weight:bold;text-decoration:none">${escapeHtml(text.join)}</a>`,
      ]
    : [];
  return {
    subject: text.subject,
    text: [text.intro, ...(p.link ? [p.link] : []), text.code, p.code, text.outro].join('\n\n'),
    html: layout(language, text.subject, [
      escapeHtml(text.intro),
      ...button,
      escapeHtml(text.code),
      `<strong style="font-size:28px;letter-spacing:4px">${escapeHtml(p.code)}</strong>`,
      escapeHtml(text.outro),
    ]),
  };
}

type Contact = {
  name: string;
  email: string;
  phone?: string | undefined;
  subject: string;
  message: string;
};

// For our own team, so in French only.
export function contactEmail({ name, email, phone, subject, message }: Contact): MailContent {
  const lines = [`De : ${name}`, `E-mail : ${email}`, ...(phone ? [`Téléphone : ${phone}`] : [])];
  const blocks = [
    lines.map(escapeHtml).join('<br>'),
    escapeHtml(message).replace(/\r?\n/g, '<br>'),
  ];
  return {
    subject: `[Contact] ${subject}`,
    text: `${lines.join('\n')}\n\n${message}`,
    html: layout('fr', subject, blocks),
  };
}
