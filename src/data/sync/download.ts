import type { Clock } from '@/lib/clock';

import type { ServerAnswer, ServerPort } from '../backend/serverPort';
import {
  LOG_TABLES,
  type DownloadStore,
  type DownloadTable,
  type LogTable,
  type TableRun,
} from './downloadStore';
import {
  ATTEMPT_COLUMNS,
  CARD_COLUMNS,
  changeMark,
  parseServerProfile,
  PRACTICE_ANSWER_COLUMNS,
  PROFILE_COLUMNS,
  REVIEW_COLUMNS,
} from './serverRows';

/*
 * Downloads the user's rows (PROMPT 022): everything after signing in, and from then on what changed since
 * the last time. Pages are ordered by the server's changed_at and then by id, so nothing is missed
 * between them. Every step can be repeated: a row that is already here changes nothing.
 */

export const PAGE_SIZE = 500;
/**
 * changed_at is when the server's transaction began, so a slow write can appear with a time a little in
 * the past (D66). Asking again from 5 minutes earlier finds it; ids remove the repeats.
 */
export const OVERLAP_MS = 5 * 60_000;

const COLUMNS: Record<LogTable, string> = {
  attempts: ATTEMPT_COLUMNS,
  practice_answers: PRACTICE_ANSWER_COLUMNS,
  flashcard_reviews: REVIEW_COLUMNS,
  personal_cards: CARD_COLUMNS,
};

export type DownloadResult =
  | { readonly kind: 'done'; /** Rows that changed something here. */ readonly changed: number }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly answer: Extract<ServerAnswer, { ok: false }> };

export interface DownloadInput {
  readonly port: ServerPort;
  readonly store: DownloadStore;
  readonly fieldId: string;
  readonly clock: Clock;
  readonly own: { readonly stopped: boolean };
  /** Called after every page with the rows received so far. */
  readonly onRows: (rows: number) => void;
}

/** An answer that does not say where to go on from. Not the rows' fault, so it is tried again later. */
const NO_MARK = { ok: false, kind: 'temporary', code: 'no_changed_at' } as const;

export async function download(input: DownloadInput): Promise<DownloadResult> {
  const { port, store, fieldId, clock, own, onRows } = input;
  const full = !store.isComplete();
  const cursors = new Map(store.state().tables.map(({ table, cursor }) => [table, cursor]));
  const run: TableRun[] = [];
  let changed = 0;
  let received = 0;

  const profile = await port.read('profiles', PROFILE_COLUMNS, [port.userId]);
  if (own.stopped) return { kind: 'stopped' };
  if (!profile.ok) return { kind: 'failed', answer: profile };
  run.push({ table: 'profiles', ...saveProfile(profile.rows) });

  for (const table of LOG_TABLES) {
    const failure = await readTable(table);
    if (failure !== null) return failure;
  }
  store.finish(run, full, clock());
  return { kind: 'done', changed };

  function saveProfile(rows: readonly unknown[]): Omit<TableRun, 'table'> {
    const [row] = rows;
    if (row === undefined) return { rows: 0, skipped: 0, cursor: null };
    const copy = parseServerProfile(row);
    const merged = copy === null ? null : store.mergeProfile(copy, fieldId, clock());
    if (merged === true) changed += 1;
    return { rows: 1, skipped: merged === null ? 1 : 0, cursor: changeMark(row)?.at ?? null };
  }

  async function readTable(
    table: LogTable,
  ): Promise<Exclude<DownloadResult, { kind: 'done' }> | null> {
    const last = full ? null : (cursors.get(table satisfies DownloadTable) ?? null);
    let cursor = last;
    let rows = 0;
    let skipped = 0;
    let from = last === null ? null : { at: overlapStart(last), id: null as string | null };
    for (;;) {
      const page = await port.readChanged(table, COLUMNS[table], from, PAGE_SIZE);
      if (own.stopped) return { kind: 'stopped' };
      if (!page.ok) return { kind: 'failed', answer: page };
      const saved = store.savePage(table, page.rows, clock());
      changed += saved.changed;
      skipped += saved.skipped;
      rows += page.rows.length;
      received += page.rows.length;
      onRows(received);
      if (page.rows.length > 0) {
        const mark = changeMark(page.rows.at(-1));
        if (mark === null) return { kind: 'failed', answer: NO_MARK };
        cursor = mark.at;
        from = mark;
      }
      if (page.rows.length < PAGE_SIZE) break;
    }
    run.push({ table, rows, skipped, cursor });
    return null;
  }
}

function overlapStart(cursor: string): string {
  return new Date(Date.parse(cursor) - OVERLAP_MS).toISOString();
}
