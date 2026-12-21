import { en } from './en.js';
import { fr, type MessageKey } from './fr.js';
import type { Language } from './language.js';

const catalogs: Record<Language, Record<MessageKey, string>> = { fr, en };

export function translate(
  language: Language,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  return catalogs[language][key].replace(
    /\{([a-zA-Z][a-zA-Z0-9]*)\}/g,
    (placeholder: string, name: string) => {
      const value = params[name];
      if (value !== undefined) return String(value);
      if (process.env.NODE_ENV === 'test') {
        throw new Error(`Missing translation parameter "${name}" for "${key}"`);
      }
      return placeholder;
    },
  );
}
