#!/usr/bin/env node
/**
 * Live check of what the sign-in server says about a deleted user (PROMPT 023.2). Development only:
 * the owner runs it against examtwin-dev, never against production.
 *
 *   node scripts/live-deletion-check.cjs
 *
 * It reads EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY from .env (no other
 * setting) and refuses to go on unless the key is a publishable key and the project in the URL is the
 * one the owner types in. It then makes one anonymous user, prints its ID and waits while the owner
 * deletes that user in the dashboard. Then it asks:
 *   (a) GET /auth/v1/user with the access token
 *   (b) a token refresh with the refresh token
 * and prints the HTTP status and error code of each. Tokens and keys stay in memory: they are never
 * printed, logged or saved.
 */
'use strict';

const { Buffer } = require('node:buffer');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createInterface } = require('node:readline/promises');
const { parseEnv } = require('node:util');

const URL_NAME = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_NAME = 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY';
/** What the auth server's source says it answers (PROMPT 023.1). Not verified live until this runs. */
const EXPECTED = {
  user: '403 user_not_found',
  refresh: '400 refresh_token_not_found',
};

/** The project ref of a hosted Supabase URL ("https://<ref>.supabase.co"), or null. */
function projectRef(url) {
  const match = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i.exec(String(url ?? '').trim());
  return match === null ? null : match[1].toLowerCase();
}

/** The role inside an older JSON Web Token key, or null. */
function jwtRole(key) {
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

/** True only for a key that may be in the app: a publishable key, or an older "anon" key. */
function isPublishableKey(key) {
  const text = String(key ?? '').trim();
  if (/^sb_publishable_/.test(text)) return true;
  return text.startsWith('eyJ') && jwtRole(text) === 'anon';
}

/** The error code in an auth server answer, without anything else of it. */
function errorCode(body) {
  if (body === null || typeof body !== 'object') return null;
  if (typeof body.error_code === 'string') return body.error_code;
  if (typeof body.code === 'string') return body.code;
  if (typeof body.error === 'string') return body.error;
  return null;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * The check itself. `env`: the two settings. `fetch`, `ask` (a question, answered with a line) and
 * `print` (a line) are given, so that tests run it without a network. Returns the exit code.
 */
async function run({ env, fetch, ask, print, now = () => Date.now() }) {
  const url = String(env[URL_NAME] ?? '').trim();
  const key = String(env[KEY_NAME] ?? '').trim();
  if (url === '' || key === '') {
    print(`Refused: ${URL_NAME} and ${KEY_NAME} must both be set in .env.`);
    return 2;
  }
  if (!isPublishableKey(key)) {
    print(`Refused: ${KEY_NAME} is not a publishable key. This script never uses any other key.`);
    return 2;
  }
  const configured = projectRef(url);
  if (configured === null) {
    print(`Refused: ${URL_NAME} is not a hosted Supabase project URL (https://<ref>.supabase.co).`);
    return 2;
  }
  const typed = (await ask('Type the project ref of examtwin-dev: ')).trim().toLowerCase();
  if (typed === '' || typed !== configured) {
    print('Refused: .env does not point to the project ref you typed. Nothing was sent.');
    return 2;
  }

  const base = url.replace(/\/$/, '');
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  const created = await fetch(`${base}/auth/v1/signup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data: {} }),
  });
  const session = await readJson(created);
  const access = session?.access_token;
  const refresh = session?.refresh_token;
  const userId = session?.user?.id;
  if (!created.ok || typeof access !== 'string' || typeof refresh !== 'string') {
    print(`Could not make an anonymous user: HTTP ${created.status} ${errorCode(session) ?? ''}`);
    return 1;
  }
  const expiresAt =
    typeof session.expires_at === 'number'
      ? session.expires_at * 1000
      : now() + Number(session.expires_in ?? 0) * 1000;
  print(`Anonymous user made. User ID: ${String(userId)}`);
  print(`Its access token is valid until ${new Date(expiresAt).toISOString()}.`);
  print('Now delete this user in the Supabase dashboard of examtwin-dev:');
  print('  Authentication > Users > find the user ID above > Delete user.');
  await ask('Press Enter once the user is deleted (before the time above). ');

  print(
    `Access token still valid now: ${now() < expiresAt ? 'yes' : 'NO (answer (a) means less)'}`,
  );
  const user = await fetch(`${base}/auth/v1/user`, {
    method: 'GET',
    headers: { apikey: key, Authorization: `Bearer ${access}` },
  });
  const userCode = errorCode(await readJson(user));
  print(`(a) GET /auth/v1/user:   HTTP ${user.status}, error code ${userCode ?? '(none)'}`);
  const refreshed = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ refresh_token: refresh }),
  });
  const refreshCode = errorCode(await readJson(refreshed));
  print(`(b) token refresh:       HTTP ${refreshed.status}, error code ${refreshCode ?? '(none)'}`);
  print(`Expected from the auth server's source: (a) ${EXPECTED.user}, (b) ${EXPECTED.refresh}.`);
  if (user.ok || refreshed.ok) {
    print('The server still knows this user: delete it in the dashboard, then run this again.');
  }
  return 0;
}

async function main() {
  let text;
  try {
    text = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
  } catch {
    console.log('Refused: no .env in this folder. Run this from the ExamTwin folder.');
    return 2;
  }
  const all = parseEnv(text);
  // Only these two settings are read; anything else in .env is left alone.
  const env = { [URL_NAME]: all[URL_NAME], [KEY_NAME]: all[KEY_NAME] };
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await run({
      env,
      fetch: globalThis.fetch,
      ask: (question) => lines.question(question),
      print: (line) => console.log(line),
    });
  } catch (error) {
    // Only the kind of error: nothing of a request or an answer is printed.
    console.log(`The check stopped: ${error instanceof Error ? error.name : 'unknown error'}`);
    return 1;
  } finally {
    lines.close();
  }
}

module.exports = { run, projectRef, isPublishableKey, errorCode, EXPECTED };

if (require.main === module) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
