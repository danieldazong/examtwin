#!/usr/bin/env node
/**
 * Live check of the question_reports table (PROMPT 024.2, D82). Development only: the owner runs it
 * against examtwin-dev, never against production, after the migration is applied there.
 *
 *   node scripts/live-report-check.cjs
 *
 * It reads EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY from .env (no other
 * setting) and refuses to go on unless the key is a publishable key and the project in the URL is the
 * one the owner types in. With one throwaway anonymous user it then:
 *   (a) sends a report
 *   (b) sends the same report again
 *   (c) tries to read reports
 *   (d) tries to send a report with another user_id
 *   (e) sends 19 more in one request (20 in all), then a 21st
 * and prints the HTTP status and error code of each, then (f) deletes that user through the
 * delete-account function, which deletes its reports too. The reports use a made-up exam
 * ("live-check"), so they can never be taken for a real one. Tokens and keys stay in memory: they are
 * never printed, logged or saved, and no server message is printed.
 */
'use strict';

const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createInterface } = require('node:readline/promises');
const { parseEnv } = require('node:util');

const { errorCode, isPublishableKey, projectRef } = require('./live-deletion-check.cjs');

const URL_NAME = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_NAME = 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY';
/** The limit's fixed message (supabase/migrations/20261228120000_question_reports.sql). */
const LIMIT_MESSAGE = 'question_report_limit';
/** What the migration and PostgREST's rules say should come back. Not verified until this runs. */
const EXPECTED = {
  send: '201',
  resend: '409 23505',
  read: '401 or 403 42501',
  otherUser: '401 or 403 42501',
  twenty: '201',
  limit: '400 PT400',
  deleted: '200',
};

const EXAM = 'live-check';
const QUESTION = 'LIVE-CHECK-Q1';

function report(id, extra = {}) {
  return { id, exam_id: EXAM, question_id: QUESTION, reason: 'other', ...extra };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** "HTTP 409, error code 23505": the status and the code, nothing else of the answer. */
async function outcome(response) {
  const body = await readJson(response);
  return { status: response.status, code: errorCode(body), body };
}

function line(label, { status, code }) {
  return `${label} HTTP ${status}, error code ${code ?? '(none)'}`;
}

/**
 * The check itself. `env`: the two settings. `fetch`, `ask` (a question, answered with a line) and
 * `print` (a line) are given, so that tests run it without a network. Returns the exit code.
 */
async function run({ env, fetch, ask, print, newId = randomUUID }) {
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
  const created = await fetch(`${base}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: {} }),
  });
  const session = await readJson(created);
  const access = session?.access_token;
  if (!created.ok || typeof access !== 'string') {
    print(`Could not make an anonymous user: HTTP ${created.status} ${errorCode(session) ?? ''}`);
    return 1;
  }
  print(`Anonymous user made. User ID: ${String(session?.user?.id)}`);
  const asUser = { apikey: key, Authorization: `Bearer ${access}` };
  const reports = `${base}/rest/v1/question_reports`;
  const insert = (rows) =>
    fetch(reports, {
      method: 'POST',
      headers: { ...asUser, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(rows),
    });

  let result = 1;
  try {
    const first = report(newId());
    print(line('(a) send a report:           ', await outcome(await insert([first]))));
    print(line('(b) send it again:           ', await outcome(await insert([first]))));
    const read = await fetch(`${reports}?select=id`, { method: 'GET', headers: asUser });
    print(line('(c) read reports:            ', await outcome(read)));
    const other = report(newId(), { user_id: newId() });
    print(line('(d) another user_id:         ', await outcome(await insert([other]))));
    const nineteen = Array.from({ length: 19 }, () => report(newId()));
    print(line('(e) 19 more (20 in all):     ', await outcome(await insert(nineteen))));
    const over = await outcome(await insert([report(newId())]));
    print(line('    a 21st:                  ', over));
    const known = over.body !== null && over.body.message === LIMIT_MESSAGE;
    print(`    the limit's own message:  ${known ? 'yes' : 'no'}`);
    result = 0;
  } finally {
    const deleted = await fetch(`${base}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { ...asUser, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const answer = await outcome(deleted);
    print(line('(f) delete the user:         ', answer));
    if (!deleted.ok) {
      print('The user was not deleted: delete it in the dashboard (Authentication > Users).');
      result = 1;
    }
  }
  print('Expected from the migration and PostgREST:');
  print(
    `  (a) ${EXPECTED.send}, (b) ${EXPECTED.resend}, (c) ${EXPECTED.read}, (d) ${EXPECTED.otherUser},`,
  );
  print(
    `  (e) ${EXPECTED.twenty} then ${EXPECTED.limit} with its own message, (f) ${EXPECTED.deleted}.`,
  );
  return result;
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
      print: (text) => console.log(text),
    });
  } catch (error) {
    // Only the kind of error: nothing of a request or an answer is printed.
    console.log(`The check stopped: ${error instanceof Error ? error.name : 'unknown error'}`);
    return 1;
  } finally {
    lines.close();
  }
}

module.exports = { run, EXPECTED, LIMIT_MESSAGE };

if (require.main === module) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
