import { describe, expect, it, jest } from '@jest/globals';

import appJson from '../../app.json';
import packageJson from '../../package.json';

// Typed by hand: Node's own types would also apply to the app's code.
const { readFileSync } = jest.requireActual<{
  readFileSync(path: string, encoding: 'utf8'): string;
}>('node:fs');

/** Jest runs from the repository root. */
const root = 'supabase';
const config = readFileSync(`${root}/config.toml`, 'utf8');

describe('supabase/config.toml', () => {
  it('turns on anonymous sign-ins and confirmed 6-digit email codes (D3, A13)', () => {
    expect(config).toMatch(/^enable_anonymous_sign_ins = true$/m);
    expect(config).toMatch(/^enable_confirmations = true$/m);
    expect(config).toMatch(/^otp_length = 6$/m);
  });

  it('sends the code, and no link, in every sign-in email', () => {
    const paths = [...config.matchAll(/^content_path = "\.\/supabase\/(.+)"$/gm)].map(
      (m) => m[1] ?? '',
    );
    expect(paths).toHaveLength(3);
    for (const path of paths) {
      const html = readFileSync(`${root}/${path}`, 'utf8');
      expect(html).toContain('{{ .Token }}');
      expect(html).not.toMatch(/ConfirmationURL|TokenHash|href/);
    }
  });

  it('uses the approved subject and words (PROMPT 020)', () => {
    expect(config.match(/^subject = "Your ExamTwin code"$/gm)).toHaveLength(3);
    const text = readFileSync(`${root}/templates/code.html`, 'utf8')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    expect(text).toBe(
      'Your ExamTwin code is {{ .Token }}. Enter it in the app to continue. The code expires in ' +
        "1 hour. If you didn't ask for this code, you can ignore this email. ExamTwin",
    );
    expect(config).toMatch(/^otp_expiry = 3600$/m);
  });

  it("allows redirects to the app's own scheme", () => {
    expect(config).toContain(`"${appJson.expo.scheme}://"`);
  });

  it('names no hosted Supabase project and holds no key', () => {
    expect(config).not.toMatch(/supabase\.(co|in)\b/);
    expect(config).not.toMatch(/sb_(publishable|secret)_|eyJ[A-Za-z0-9_-]{10}/);
  });
});

describe('the Supabase CLI', () => {
  it('is pinned to one exact version, as a development tool only', () => {
    expect(packageJson.devDependencies.supabase).toMatch(/^\d+\.\d+\.\d+$/);
    expect(packageJson.dependencies).not.toHaveProperty('supabase');
  });
});
