import type { FastifyRequest } from 'fastify';
import type { Language } from './language.js';
import { resolveLanguage } from './resolve-language.js';

// Authentication will attach the profile language with this key.
export const REQUEST_PROFILE_LANGUAGE = Symbol('REQUEST_PROFILE_LANGUAGE');

type RequestWithProfileLanguage = FastifyRequest & {
  [REQUEST_PROFILE_LANGUAGE]?: Language;
};

export function languageOfRequest(request: FastifyRequest): Language {
  const profileLanguage = (request as RequestWithProfileLanguage)[REQUEST_PROFILE_LANGUAGE];
  const header = request.headers['accept-language'];
  const acceptLanguage = Array.isArray(header) ? header[0] : header;
  return resolveLanguage({ profileLanguage, acceptLanguage });
}
