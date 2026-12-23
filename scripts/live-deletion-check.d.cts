/** Types of live-deletion-check.cjs, for its tests. */
export interface LiveCheckDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly ask: (question: string) => Promise<string>;
  readonly print: (line: string) => void;
  readonly now?: () => number;
}
export function run(deps: LiveCheckDeps): Promise<number>;
export function projectRef(url: string | undefined): string | null;
export function isPublishableKey(key: string | undefined): boolean;
export function errorCode(body: unknown): string | null;
export const EXPECTED: { readonly user: string; readonly refresh: string };
