# scripts

Content tooling: import, validate and export the question bank.

## repeat-tests.mjs

Runs the whole Jest suite many times to find flaky tests (PROMPT 009.1). No dependencies.

```
node scripts/repeat-tests.mjs --runs 20
node scripts/repeat-tests.mjs --runs 10 --in-band
node scripts/repeat-tests.mjs --runs 30 --out ./test-runs
```

Each run's `--json` result is saved (by default in a folder in the system temp directory). Every
failing test is printed with its file, name and message, then a summary. Exit code 1 if any run
failed.
