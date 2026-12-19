/**
 * The app's only way to write to the console (ESLint: no-console in src). Every message passes
 * through redact first, so a key, token, code or email address never reaches a log, even when it
 * arrives inside an error message from a library (PROMPT 020, docs/SECURITY.md).
 */

const MASK = '[hidden]';

const SECRET_PATTERNS: readonly RegExp[] = [
  // Email addresses.
  /[^\s@<>"'(),:;]+@[^\s@<>"'(),:;]+\.[^\s@<>"'(),:;]+/g,
  // JSON Web Tokens (access tokens, older Supabase keys), complete or cut short.
  /\beyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)*/g,
  // Supabase keys and access tokens.
  /\bsb[a-z]?_[A-Za-z0-9_-]+/g,
  // Whatever follows "Bearer", and named token or key values.
  /\bBearer\s+\S+/gi,
  /\b(?:access_token|refresh_token|apikey|api_key|password|token)\b["']?\s*[:=]\s*["']?[^\s"',}&]+/gi,
  // Encryption keys and other long hexadecimal values.
  /\b[0-9a-f]{32,}\b/gi,
  // One-time codes: any separate 6-digit number.
  /\b\d{6}\b/g,
];

/** The text with everything that looks secret or personal replaced by "[hidden]". */
export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((result, pattern) => result.replace(pattern, MASK), text);
}

export const log = {
  /** Messages are strings on purpose: an object could carry a session. */
  warn(message: string): void {
    console.warn(redact(message));
  },
};
