export const fr = {
  'problem.auth.invalid_credentials.title': 'Authentification impossible',
  'problem.auth.invalid_credentials.detail': 'Les identifiants fournis sont incorrects.',
  'problem.auth.unauthenticated.title': 'Connexion requise',
  'problem.auth.unauthenticated.detail': 'Connectez-vous pour continuer.',
  'problem.auth.forbidden.title': 'Accès refusé',
  'problem.auth.forbidden.detail': 'Vous n’êtes pas autorisé à effectuer cette action.',
  'problem.common.not_found.title': 'Ressource introuvable',
  'problem.common.not_found.detail': 'La ressource demandée est introuvable.',
  'problem.common.validation_failed.title': 'Validation impossible',
  'problem.common.validation_failed.detail': 'Certains champs sont invalides.',
  'problem.reservation.overlap.title': 'Créneau indisponible',
  'problem.reservation.overlap.detail': 'Ce créneau chevauche une réservation existante.',
  'problem.common.too_many_requests.title': 'Trop de requêtes',
  'problem.common.too_many_requests.detail': 'Veuillez patienter avant de réessayer.',
  'problem.common.internal.title': 'Erreur interne',
  'problem.common.internal.detail': 'Une erreur inattendue est survenue.',
  'validation.field_invalid': 'Le champ {field} est invalide.',
} as const;

export type MessageKey = keyof typeof fr;
