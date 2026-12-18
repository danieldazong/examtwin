import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { DeckRef, DeckSummary } from '@/data/services/flashcardService';
import { appStrings } from '@/strings';

import { domainName } from '../results/resultsData';

const f = appStrings.flashcards;

/** One deck as the Flashcards tab shows it. */
export interface DeckRow {
  readonly key: string;
  readonly deck: DeckRef;
  readonly name: string;
  readonly summary: DeckSummary;
  /** Cards a session would offer now: due plus new (the session takes at most 20). */
  readonly studyable: number;
}

export type FlashcardsHomeState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly decks: readonly DeckRow[];
      readonly myCards: DeckRow;
      /** Content cards on the device, locked ones included (0: no flashcards installed). */
      readonly contentCards: number;
    };

/** The deck's key in routes and test ids: the domain id, or "my-cards". */
export function deckKey(deck: DeckRef): string {
  return deck.kind === 'my-cards' ? 'my-cards' : deck.domainId;
}

/** The study route of a deck. */
export function studyHref(deck: DeckRef): string {
  return deck.kind === 'my-cards'
    ? '/flashcards/study?deck=my-cards'
    : `/flashcards/study?domain=${encodeURIComponent(deck.domainId)}`;
}

/** The deck asked for by the study route's params, or null when they are not valid. */
export function parseDeckParams(
  exam: ExamConfig | null,
  params: Record<string, unknown>,
): DeckRef | null {
  if (exam === null) return null;
  if (params.deck === 'my-cards' && params.domain === undefined) return { kind: 'my-cards' };
  const domain = params.domain;
  if (typeof domain !== 'string' || params.deck !== undefined) return null;
  return exam.domains.some((d) => d.id === domain) ? { kind: 'domain', domainId: domain } : null;
}

export function deckName(exam: ExamConfig, deck: DeckRef): string {
  return deck.kind === 'my-cards' ? f.myCards : domainName(exam, deck.domainId);
}

/** Reads the decks of the current exam. Never throws. */
export function loadFlashcardsHome(
  services: Pick<Services, 'flashcards'>,
  exam: ExamConfig | null,
): FlashcardsHomeState {
  if (exam === null) return { kind: 'no_exam' };
  try {
    const result = services.flashcards.decks(exam.id);
    if (!result.ok) return { kind: 'error' };
    const rows = result.decks.map((summary): DeckRow => ({
      key: deckKey(summary.deck),
      deck: summary.deck,
      name: deckName(exam, summary.deck),
      summary,
      studyable: summary.counts.due + summary.counts.newCount,
    }));
    const myCards = rows.find((row) => row.deck.kind === 'my-cards')!;
    const decks = rows.filter((row) => row.deck.kind === 'domain');
    const contentCards = decks.reduce(
      (n, row) => n + row.summary.available + row.summary.locked,
      0,
    );
    return { kind: 'ready', decks, myCards, contentCards };
  } catch {
    return { kind: 'error' };
  }
}
