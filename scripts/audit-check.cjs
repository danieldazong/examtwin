#!/usr/bin/env node
/**
 * The CI dependency audit (PROMPT 023.5, decision D80). Runs `npm audit --omit=dev --json` and fails on
 * every high or critical finding, except two advisories of domutils that ExamTwin never reaches, until
 * the exception expires. It also fails when the audit errors, gives no result or cannot be read.
 *
 *   node scripts/audit-check.cjs
 *
 * Moderate and low findings never fail it, as before.
 */
'use strict';

const { spawnSync } = require('node:child_process');

/** The only accepted findings: these advisory IDs, in this package only (D80). */
const ALLOWED = [
  { id: 'GHSA-42h4-gpjh-8xhf', packageName: 'domutils' },
  { id: 'GHSA-67qx-9g9r-35qr', packageName: 'domutils' },
];
/** The last day the exception holds, in UTC. From the next day the script always fails. */
const EXPIRES = '2027-03-31';
const REASON =
  'domutils is used only by css-select in react-native-svg\'s CSS module ("react-native-svg/css"), ' +
  'which ExamTwin does not import. It was shown absent from the iOS and Android production bundles ' +
  '(PROMPT 023.5), and test/lint/svgBoundary.test.ts fails if src starts to use it. No react-native-svg ' +
  'release uses a fixed css-select. Review before beta (M11), or sooner if react-native-svg moves to ' +
  'css-select 7 or the app parses SVG or CSS text.';
const BLOCKING = new Set(['high', 'critical']);

/** The end of the expiry day, in UTC milliseconds. */
function expiresAt() {
  return Date.parse(`${EXPIRES}T23:59:59.999Z`);
}

/** The advisory ID (GHSA-...) in an advisory's URL, or null. */
function advisoryId(advisory) {
  const match = /(GHSA(?:-[a-z0-9]{4}){3})\s*$/i.exec(String(advisory?.url ?? ''));
  return match === null ? null : match[1];
}

function isAllowed(packageName, id) {
  return ALLOWED.some((allowed) => allowed.id === id && allowed.packageName === packageName);
}

/**
 * Reads the audit's JSON report. Returns { ok: true, blocking, allowed } or { ok: false, problem }.
 * Anything it does not understand is a problem, never a pass.
 */
function readReport(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, problem: 'no output' };
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'the output is not JSON' };
  }
  if (report === null || typeof report !== 'object') {
    return { ok: false, problem: 'the output is not a report' };
  }
  if (report.error !== undefined) {
    const code = typeof report.error?.code === 'string' ? report.error.code : 'unknown';
    return { ok: false, problem: `npm audit failed (${code})` };
  }
  const { vulnerabilities, metadata } = report;
  const counts = metadata?.vulnerabilities;
  if (
    vulnerabilities === null ||
    typeof vulnerabilities !== 'object' ||
    Array.isArray(vulnerabilities)
  ) {
    return { ok: false, problem: 'the report has no list of findings' };
  }
  if (
    counts === null ||
    typeof counts !== 'object' ||
    !Number.isInteger(counts.high) ||
    !Number.isInteger(counts.critical)
  ) {
    return { ok: false, problem: 'the report has no totals' };
  }

  const blocking = [];
  const allowed = [];
  let severe = 0;
  for (const [name, entry] of Object.entries(vulnerabilities)) {
    if (entry === null || typeof entry !== 'object' || !Array.isArray(entry.via)) {
      return { ok: false, problem: `the finding for ${name} cannot be read` };
    }
    if (BLOCKING.has(entry.severity)) severe += 1;
    for (const via of entry.via) {
      if (typeof via === 'string') {
        // A finding passed on from another package: that package's own entry holds the advisory.
        if (vulnerabilities[via] === undefined) {
          return {
            ok: false,
            problem: `${name} depends on ${via}, which the report does not list`,
          };
        }
        continue;
      }
      if (via === null || typeof via !== 'object' || typeof via.severity !== 'string') {
        return { ok: false, problem: `an advisory for ${name} cannot be read` };
      }
      if (!BLOCKING.has(via.severity)) continue;
      const id = advisoryId(via);
      const packageName = typeof via.name === 'string' ? via.name : name;
      const finding = {
        packageName,
        id: id ?? 'unknown',
        severity: via.severity,
        title: String(via.title ?? ''),
      };
      if (id !== null && packageName === name && isAllowed(name, id)) allowed.push(finding);
      else blocking.push(finding);
    }
  }
  // The totals and the list must agree: high or critical findings with no advisory behind them are unread.
  if (counts.high + counts.critical > 0 && severe === 0) {
    return { ok: false, problem: 'the totals list high findings that the report does not show' };
  }
  if (severe > 0 && blocking.length + allowed.length === 0) {
    return { ok: false, problem: 'high findings without any advisory' };
  }
  return { ok: true, blocking, allowed };
}

/** Runs the real audit. npm exits 1 whenever it finds anything, so only the report decides. */
function npmAudit() {
  const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  // On Windows npm is a .cmd file, which needs a shell: one fixed command, with nothing added to it.
  const result =
    process.platform === 'win32'
      ? spawnSync('npm audit --omit=dev --json', { ...options, shell: true })
      : spawnSync('npm', ['audit', '--omit=dev', '--json'], options);
  return { status: result.status, stdout: result.stdout, error: result.error ?? null };
}

/** Checks the audit. Returns the exit code: 0 passes, 1 fails. */
function run({ audit = npmAudit, now = Date.now, print = console.log } = {}) {
  print(
    `Dependency audit (D80). Accepted until ${EXPIRES}: ${ALLOWED.map((a) => `${a.id} in ${a.packageName}`).join(', ')}.`,
  );
  print(`Reason: ${REASON}`);
  if (now() > expiresAt()) {
    print(
      `FAIL: the exception expired on ${EXPIRES}. Review it (D80) and remove or renew it in scripts/audit-check.cjs.`,
    );
    return 1;
  }
  let result;
  try {
    result = audit();
  } catch {
    result = { status: null, stdout: '', error: new Error('could not start') };
  }
  if (result.error !== null && result.error !== undefined) {
    print('FAIL: npm audit could not be run.');
    return 1;
  }
  if (result.status === null) {
    print('FAIL: npm audit stopped before it finished.');
    return 1;
  }
  const read = readReport(result.stdout);
  if (!read.ok) {
    print(`FAIL: the audit result cannot be used: ${read.problem}.`);
    return 1;
  }
  for (const finding of read.allowed) {
    print(
      `Accepted (D80): ${finding.severity} ${finding.id} in ${finding.packageName}: ${finding.title}`,
    );
  }
  if (read.blocking.length > 0) {
    for (const finding of read.blocking) {
      print(`FAIL: ${finding.severity} ${finding.id} in ${finding.packageName}: ${finding.title}`);
    }
    print(`${read.blocking.length} high or critical finding(s) are not accepted.`);
    return 1;
  }
  print('OK: no high or critical finding other than the accepted ones.');
  return 0;
}

module.exports = { run, readReport, advisoryId, ALLOWED, EXPIRES, REASON };

if (require.main === module) {
  process.exitCode = run();
}
