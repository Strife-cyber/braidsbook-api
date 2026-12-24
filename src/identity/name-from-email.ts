// What we call someone until they tell us: ines.martin@example.com is Ines.
export function nameFromEmail(email: string): string {
  const [local = ''] = email.split('@');
  const [word = local] = local.match(/\p{L}+/u) ?? [];
  return word.charAt(0).toUpperCase() + word.slice(1);
}
