import type { ErrorCode } from './error-codes.js';

export const LANGUAGES = ['fr', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'fr';

type Catalog = Record<ErrorCode, string>;

// Typed as Record<Language, Catalog>: a missing language or code fails the build.
export const ERROR_MESSAGES: Record<Language, Catalog> = {
  fr: {
    'validation.failed': 'Certaines données sont invalides.',
    'auth.unauthenticated': 'Connexion requise.',
    'auth.forbidden': "Vous n'avez pas accès à cette ressource.",
    'common.notFound': 'Ressource introuvable.',
    'common.rateLimited': 'Trop de requêtes, réessayez plus tard.',
    'common.internal': 'Une erreur est survenue.',
  },
  en: {
    'validation.failed': 'Some fields are invalid.',
    'auth.unauthenticated': 'Sign-in required.',
    'auth.forbidden': 'You do not have access to this resource.',
    'common.notFound': 'Resource not found.',
    'common.rateLimited': 'Too many requests, try again later.',
    'common.internal': 'Something went wrong.',
  },
};

export function pickLanguage(acceptLanguage: string | undefined): Language {
  const tags = (acceptLanguage ?? '')
    .split(',')
    .map((part) => part.trim().slice(0, 2).toLowerCase());
  return LANGUAGES.find((lang) => tags.includes(lang)) ?? DEFAULT_LANGUAGE;
}
