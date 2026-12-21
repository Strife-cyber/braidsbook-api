import type { Language } from './language.js';

export type LanguageResolutionInput = {
  profileLanguage?: Language;
  acceptLanguage?: string;
};

type WeightedTag = { tag: string; quality: number; index: number };

function parseTag(part: string, index: number): WeightedTag | undefined {
  const pieces = part.split(';');
  const tag = pieces[0]?.trim().toLowerCase();
  if (!tag) return undefined;

  let quality = 1;
  for (const piece of pieces.slice(1)) {
    const match = /^q\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*$/i.exec(piece.trim());
    const value = match?.[1];
    if (value !== undefined) quality = Number.parseFloat(value);
  }
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) return undefined;
  return { tag, quality, index };
}

function languageForTag(tag: string): Language | undefined {
  if (tag === 'fr' || tag.startsWith('fr-')) return 'fr';
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  return undefined;
}

export function resolveLanguage({
  profileLanguage,
  acceptLanguage,
}: LanguageResolutionInput): Language {
  if (profileLanguage !== undefined) return profileLanguage;

  const tags = (acceptLanguage ?? '')
    .split(',')
    .map(parseTag)
    .filter((tag): tag is WeightedTag => tag !== undefined)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);

  for (const { tag } of tags) {
    const language = languageForTag(tag);
    if (language !== undefined) return language;
  }
  return 'fr';
}
