/**
 * DEVELOPMENT CONTENT ENTRY (D18, D33). AI-drafted, unreviewed questions and flashcards: never
 * shipped.
 *
 * App code never imports this file. It is reached only through the "@dev-content" alias, which
 * metro.config.js points here ONLY when EXPO_PUBLIC_DEV_CONTENT=1 at bundle time; otherwise the
 * alias points to ./dev-content.stub.ts and none of this content is in the bundle. Jest maps the
 * alias to the stub. Only src/data/devContent.ts may import the alias (lint), and it refuses to
 * load unless __DEV__ is true.
 */
import ptceDevFlashcards from './ptce/dev/dev-flashcards.json';
import ptceDevForm from './ptce/dev/dev-form-1.json';
import ptceDevQuestions from './ptce/dev/dev-questions.json';

/** Development content per exam id. Untrusted: the loader validates everything before writing. */
export const devContent: Readonly<
  Record<
    string,
    {
      readonly questions: readonly unknown[];
      readonly forms: readonly unknown[];
      readonly flashcards: readonly unknown[];
    }
  >
> = {
  ptce: { questions: ptceDevQuestions, forms: [ptceDevForm], flashcards: ptceDevFlashcards },
};
