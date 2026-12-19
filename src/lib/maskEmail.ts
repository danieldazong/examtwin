/** Hides most of an email address for the screen: "dana@gmail.com" becomes "d***@gmail.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const first = [...email][0] ?? '';
  return `${first}***${email.slice(at)}`;
}
