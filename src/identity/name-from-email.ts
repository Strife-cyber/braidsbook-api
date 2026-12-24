// What we call someone until they tell us: ines.martin@example.com is Ines.
// Never digits: they may be a phone number, and others see this name.
export function nameFromEmail(email: string): string {
  const word = email.split('@')[0]?.match(/\p{L}+/u)?.[0] ?? 'client';
  return word.charAt(0).toUpperCase() + word.slice(1);
}
