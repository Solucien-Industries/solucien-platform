export const PASSWORD_MIN_LENGTH = 10;
/** Shared client/server password rule (server is authoritative). */
export function passwordProblem(pw: string): string | null {
  if (pw.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Include at least one letter and one number.';
  if (/^(password|1234567890|qwertyuiop)/i.test(pw)) return 'That password is too common.';
  return null;
}
export type SocialProviderId = 'google' | 'microsoft' | 'apple' | 'facebook' | 'mock';
