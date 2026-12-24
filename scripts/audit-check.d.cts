/** Types of audit-check.cjs, for its tests. */
export interface AuditResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly error: Error | null;
}
export interface Finding {
  readonly packageName: string;
  readonly id: string;
  readonly severity: string;
  readonly title: string;
}
export interface AuditCheckDeps {
  readonly audit?: () => AuditResult;
  readonly now?: () => number;
  readonly print?: (line: string) => void;
}
export function run(deps?: AuditCheckDeps): number;
export function readReport(text: string):
  | {
      readonly ok: true;
      readonly blocking: readonly Finding[];
      readonly allowed: readonly Finding[];
    }
  | { readonly ok: false; readonly problem: string };
export function advisoryId(advisory: unknown): string | null;
export const ALLOWED: readonly { readonly id: string; readonly packageName: string }[];
export const EXPIRES: string;
export const REASON: string;
