/** Types of live-report-check.cjs, for its tests. */
export interface LiveReportCheckDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly ask: (question: string) => Promise<string>;
  readonly print: (line: string) => void;
  readonly newId?: () => string;
}
export function run(deps: LiveReportCheckDeps): Promise<number>;
export const EXPECTED: Readonly<Record<string, string>>;
export const LIMIT_MESSAGE: string;
