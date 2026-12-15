/**
 * The "@dev-content" alias (D33). metro.config.js resolves it at bundle time to
 * exams/dev-content.ts when EXPO_PUBLIC_DEV_CONTENT=1, otherwise to exams/dev-content.stub.ts
 * (null). Jest maps it to the stub. Declared here so TypeScript accepts the import without a new
 * "paths" entry in tsconfig.json.
 */
declare module '@dev-content' {
  /** Development content per exam id (untrusted), or null when it is not in this bundle. */
  export const devContent: Readonly<
    Record<string, { readonly questions: readonly unknown[]; readonly forms: readonly unknown[] }>
  > | null;
}
