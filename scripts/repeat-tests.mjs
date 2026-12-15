#!/usr/bin/env node
/**
 * Runs the whole Jest suite many times to find flaky tests (PROMPT 009.1).
 *
 *   node scripts/repeat-tests.mjs --runs 20
 *   node scripts/repeat-tests.mjs --runs 10 --in-band
 *   node scripts/repeat-tests.mjs --runs 30 --out ./my-runs
 *
 * Each run writes Jest's --json result to <out>/run-<mode>-<n>.json (default: a folder in the
 * system temp directory). Every failing test is printed with its file, name and first message
 * line, then a summary. Exits 1 if any run failed. No dependencies beyond Node and Jest.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

function parseArgs(argv) {
  const args = { runs: 20, inBand: false, out: join(tmpdir(), 'examtwin-test-runs') };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--in-band') args.inBand = true;
    else if (arg === '--runs') args.runs = Number(argv[(i += 1)]);
    else if (arg === '--out') args.out = resolve(argv[(i += 1)]);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(args.runs) || args.runs < 1) throw new Error('--runs must be 1 or more');
  return args;
}

function runOnce(jestBin, outputFile, inBand) {
  const jestArgs = [jestBin, '--json', `--outputFile=${outputFile}`, '--silent'];
  if (inBand) jestArgs.push('--runInBand');
  const started = Date.now();
  const child = spawnSync(process.execPath, jestArgs, { encoding: 'utf8', env: process.env });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  let result;
  try {
    result = JSON.parse(readFileSync(outputFile, 'utf8'));
  } catch {
    return { seconds, crashed: true, stderr: child.stderr.slice(-2000), failures: [] };
  }
  const failures = [];
  for (const file of result.testResults) {
    const name = relative(process.cwd(), file.name);
    if (file.status === 'failed' && file.assertionResults.length === 0) {
      failures.push({ file: name, test: '(suite failed to run)', message: file.message });
    }
    for (const test of file.assertionResults) {
      if (test.status !== 'failed') continue;
      failures.push({ file: name, test: test.fullName, message: test.failureMessages.join('\n') });
    }
  }
  return { seconds, crashed: false, result, failures };
}

function firstLines(text, count) {
  // Strip ANSI colour codes so the report is readable in any terminal or file.
  const plain = text.replace(/\u001b\[[0-9;]*m/g, '');
  return plain.split('\n').filter(Boolean).slice(0, count).join('\n      ');
}

function main() {
  const { runs, inBand, out } = parseArgs(process.argv.slice(2));
  const jestBin = resolve('node_modules', 'jest', 'bin', 'jest.js');
  const mode = inBand ? 'in-band' : 'parallel';
  mkdirSync(out, { recursive: true });
  console.log(`Running the full suite ${runs} times (${mode}); JSON results in ${out}`);

  let failedRuns = 0;
  for (let n = 1; n <= runs; n += 1) {
    const outputFile = join(out, `run-${mode}-${n}.json`);
    const run = runOnce(jestBin, outputFile, inBand);
    if (run.crashed) {
      failedRuns += 1;
      console.log(`run ${n}: JEST CRASHED (no JSON) after ${run.seconds}s\n${run.stderr}`);
      continue;
    }
    const { numPassedTests, numFailedTests, numTotalTests } = run.result;
    const status = run.failures.length === 0 && run.result.success ? 'ok' : 'FAILED';
    console.log(
      `run ${n}: ${status} ${numPassedTests}/${numTotalTests} passed, ${numFailedTests} failed, ${run.seconds}s`,
    );
    if (status === 'FAILED') failedRuns += 1;
    for (const failure of run.failures) {
      console.log(`  x ${failure.file} > ${failure.test}\n      ${firstLines(failure.message, 6)}`);
    }
  }
  console.log(
    `Summary (${mode}): ${runs - failedRuns} of ${runs} runs passed, ${failedRuns} failed`,
  );
  process.exitCode = failedRuns === 0 ? 0 : 1;
}

main();
