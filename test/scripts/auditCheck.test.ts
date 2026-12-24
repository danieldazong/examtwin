import { describe, expect, it, jest } from '@jest/globals';

import { ALLOWED, EXPIRES, readReport, run, type AuditResult } from '../../scripts/audit-check.cjs';

/*
 * PROMPT 023.5 (D80): the CI dependency audit. The audit itself is a fake: these tests never call npm
 * or the network. The fixture is the real `npm audit --omit=dev --json` of 2026-12-24.
 */

/** The part of node:fs this test uses (@types/node is not installed). Paths are from the repository root. */
const { readFileSync } = jest.requireActual<{
  readFileSync(path: string, encoding: 'utf8'): string;
}>('node:fs');

const REAL = readFileSync('test/scripts/fixtures/npm-audit-2026-12-24.json', 'utf8');
const TODAY = Date.UTC(2026, 11, 24, 9);
const LAST_DAY = Date.UTC(2027, 2, 31, 23, 59, 59);
const NEXT_DAY = Date.UTC(2027, 3, 1, 0, 0, 0);

type Report = {
  vulnerabilities: Record<string, Record<string, unknown>>;
  metadata: { vulnerabilities: Record<string, number> };
};

const real = (): Report => JSON.parse(REAL) as Report;

/** An advisory of npm audit's report, as npm writes it. */
function advisory(name: string, id: string, severity: string) {
  return {
    source: 1,
    name,
    dependency: name,
    title: `${name}: a problem`,
    url: `https://github.com/advisories/${id}`,
    severity,
    cwe: [],
    cvss: { score: 0, vectorString: null },
    range: '<1.0.0',
  };
}

/** Adds a finding of its own to a report, with its totals. */
function withFinding(report: Report, name: string, id: string, severity: string): Report {
  report.vulnerabilities[name] = {
    name,
    severity,
    isDirect: false,
    via: [advisory(name, id, severity)],
    effects: [],
    range: '<1.0.0',
    nodes: [`node_modules/${name}`],
    fixAvailable: false,
  };
  report.metadata.vulnerabilities[severity] = (report.metadata.vulnerabilities[severity] ?? 0) + 1;
  report.metadata.vulnerabilities.total = (report.metadata.vulnerabilities.total ?? 0) + 1;
  return report;
}

/** Runs the check with this audit result, and returns its exit code and what it printed. */
function check(
  result: Partial<AuditResult> | (() => AuditResult),
  now = TODAY,
): { code: number; out: string } {
  const lines: string[] = [];
  const audit =
    typeof result === 'function'
      ? result
      : () => ({ status: 1, stdout: REAL, error: null, ...result });
  const code = run({ audit, now: () => now, print: (line) => lines.push(line) });
  return { code, out: lines.join('\n') };
}

const report = (value: unknown) => ({ stdout: JSON.stringify(value) });

describe('the accepted findings (D80)', () => {
  it('passes on the real audit of 2026-12-24: only the two domutils advisories are high', () => {
    const { code, out } = check({});
    expect(code).toBe(0);
    expect(out).toContain('Accepted (D80): high GHSA-42h4-gpjh-8xhf in domutils');
    expect(out).toContain('Accepted (D80): high GHSA-67qx-9g9r-35qr in domutils');
    expect(out).toContain('OK: no high or critical finding other than the accepted ones.');
    expect(out).not.toContain('FAIL');
  });

  it('allows exactly these two advisories, only in domutils, until 2027-03-31', () => {
    expect(ALLOWED).toEqual([
      { id: 'GHSA-42h4-gpjh-8xhf', packageName: 'domutils' },
      { id: 'GHSA-67qx-9g9r-35qr', packageName: 'domutils' },
    ]);
    expect(EXPIRES).toBe('2027-03-31');
  });

  it.each([
    ['a pass', {}],
    ['a failure', { stdout: '' }],
  ])('prints the reason and the expiry on every run: %s', (_name, result) => {
    const { out } = check(result);
    expect(out.split('\n')[0]).toBe(
      'Dependency audit (D80). Accepted until 2027-03-31: GHSA-42h4-gpjh-8xhf in domutils, GHSA-67qx-9g9r-35qr in domutils.',
    );
    expect(out.split('\n')[1]).toMatch(
      /^Reason: domutils is used only by css-select in react-native-svg/,
    );
    expect(out).toContain('Review before beta (M11)');
  });

  it('moderate findings never fail it', () => {
    expect(
      check(report(withFinding(real(), 'some-tool', 'GHSA-aaaa-bbbb-cccc', 'moderate'))).code,
    ).toBe(0);
  });
});

describe('any other high or critical finding fails', () => {
  it.each(['high', 'critical'])('a %s finding in another package', (severity) => {
    const { code, out } = check(
      report(withFinding(real(), 'other-package', 'GHSA-aaaa-bbbb-cccc', severity)),
    );
    expect(code).toBe(1);
    expect(out).toContain(`FAIL: ${severity} GHSA-aaaa-bbbb-cccc in other-package`);
    expect(out).toContain('1 high or critical finding(s) are not accepted.');
  });

  it('a new high advisory in domutils itself', () => {
    const next = real();
    (next.vulnerabilities.domutils!.via as unknown[]).push(
      advisory('domutils', 'GHSA-dddd-eeee-ffff', 'high'),
    );
    const { code, out } = check(report(next));
    expect(code).toBe(1);
    expect(out).toContain('FAIL: high GHSA-dddd-eeee-ffff in domutils');
  });

  it('a moderate domutils advisory that becomes high', () => {
    const next = real();
    const via = next.vulnerabilities.domutils!.via as { url: string; severity: string }[];
    via.find((v) => v.url.endsWith('GHSA-f3vc-4w2g-4762'))!.severity = 'high';
    expect(check(report(next)).code).toBe(1);
  });

  it('an accepted advisory ID in any other package', () => {
    const { code, out } = check(
      report(withFinding(real(), 'css-what', 'GHSA-42h4-gpjh-8xhf', 'high')),
    );
    expect(code).toBe(1);
    expect(out).toContain('FAIL: high GHSA-42h4-gpjh-8xhf in css-what');
  });

  it('a high finding of css-what or css-select of their own', () => {
    for (const name of ['css-what', 'css-select']) {
      const next = real();
      (next.vulnerabilities[name]!.via as unknown[]).push(
        advisory(name, 'GHSA-gggg-hhhh-jjjj', 'high'),
      );
      expect(check(report(next)).code).toBe(1);
    }
  });

  it('an advisory whose ID cannot be read', () => {
    const next = withFinding(real(), 'other-package', 'GHSA-aaaa-bbbb-cccc', 'high');
    (next.vulnerabilities['other-package']!.via as { url: string }[])[0]!.url = '';
    const { code, out } = check(report(next));
    expect(code).toBe(1);
    expect(out).toContain('FAIL: high unknown in other-package');
  });
});

describe('after the expiry date', () => {
  it('still passes on the last day', () => {
    expect(check({}, LAST_DAY).code).toBe(0);
  });

  it('fails from the next day, even with nothing found, and says what to do', () => {
    const empty = {
      auditReportVersion: 2,
      vulnerabilities: {},
      metadata: {
        vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
      },
    };
    for (const result of [{}, report(empty)]) {
      const { code, out } = check(result, NEXT_DAY);
      expect(code).toBe(1);
      expect(out).toContain('FAIL: the exception expired on 2027-03-31.');
    }
  });
});

describe('an audit that errors, gives no result or cannot be read fails', () => {
  it.each<[string, Partial<AuditResult>, string]>([
    [
      'npm cannot be started',
      { error: new Error('ENOENT'), stdout: '' },
      'npm audit could not be run',
    ],
    ['npm is stopped', { status: null, stdout: '' }, 'npm audit stopped before it finished'],
    ['no output', { stdout: '' }, 'no output'],
    ['only spaces', { stdout: '  \n' }, 'no output'],
    ['not JSON', { stdout: 'npm ERR! network' }, 'the output is not JSON'],
    ['cut off', { stdout: REAL.slice(0, 2000) }, 'the output is not JSON'],
    ['not a report', { stdout: '42' }, 'the output is not a report'],
    [
      'npm reports an error',
      report({
        error: { code: 'ENOAUDIT', summary: 'Your configured registry does not support audit' },
      }),
      'npm audit failed (ENOAUDIT)',
    ],
    [
      'no list of findings',
      report({ metadata: real().metadata }),
      'the report has no list of findings',
    ],
    ['no totals', report({ vulnerabilities: {} }), 'the report has no totals'],
  ])('%s', (_name, result, problem) => {
    const { code, out } = check(result);
    expect(code).toBe(1);
    expect(out).toContain('FAIL');
    expect(out).toContain(problem);
    expect(out).not.toContain('OK:');
  });

  it('the audit throws', () => {
    const { code, out } = check(() => {
      throw new Error('broken');
    });
    expect(code).toBe(1);
    expect(out).toContain('FAIL: npm audit could not be run.');
  });

  it('the totals list high findings that the list does not show', () => {
    const next = real();
    next.metadata.vulnerabilities.high = 3;
    next.vulnerabilities = {};
    expect(check(report(next)).out).toContain(
      'the totals list high findings that the report does not show',
    );
  });

  it('a high finding with no advisory behind it', () => {
    const next = real();
    delete next.vulnerabilities.domutils;
    delete next.vulnerabilities['css-what'];
    next.vulnerabilities['css-select']!.via = [];
    const { code, out } = check(report(next));
    expect(code).toBe(1);
    expect(out).toContain('high findings without any advisory');
  });

  it('a finding passed on from a package the report does not list', () => {
    const next = real();
    delete next.vulnerabilities.domutils;
    const { code, out } = check(report(next));
    expect(code).toBe(1);
    expect(out).toContain('css-select depends on domutils, which the report does not list');
  });

  it('a finding or an advisory it cannot read', () => {
    const broken = real();
    broken.vulnerabilities.domutils!.via = 'high' as unknown as unknown[];
    expect(readReport(JSON.stringify(broken))).toEqual({
      ok: false,
      problem: 'the finding for domutils cannot be read',
    });
    const odd = real();
    (odd.vulnerabilities.domutils!.via as unknown[]).push({ url: 'x' });
    expect(readReport(JSON.stringify(odd))).toEqual({
      ok: false,
      problem: 'an advisory for domutils cannot be read',
    });
  });
});

describe('the real audit command', () => {
  it('is npm audit --omit=dev --json, and CI runs this script in its own job', () => {
    const script = readFileSync('scripts/audit-check.cjs', 'utf8');
    expect(script).toContain("'npm audit --omit=dev --json'");
    expect(script).toContain("['audit', '--omit=dev', '--json']");
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(ci).toMatch(/name: Dependency audit\n[\s\S]*?run: node scripts\/audit-check\.cjs/);
    // No step runs npm audit on its own any more.
    expect(ci).not.toMatch(/run: npm audit/);
  });
});
