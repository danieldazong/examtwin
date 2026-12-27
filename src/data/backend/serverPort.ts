import type { SupabaseClient } from '@supabase/supabase-js';

/*
 * The few requests the sync makes (PROMPT 021), so that Supabase stays inside src/data/backend. The
 * rows are checked by the caller (src/data/sync/serverRows.ts). A server error becomes a kind and a
 * short code here; its text goes no further, because it can quote the row.
 */

type Row = Readonly<Record<string, unknown>> & { readonly id: string };

export type ServerAnswer =
  | { readonly ok: true; readonly rows: readonly unknown[] }
  | {
      readonly ok: false;
      /**
       * connection: no answer at all. temporary: the server cannot do it now, the same request may
       * work later. not_ready: the server lacks a column or table this app needs, until its migration
       * is applied. refused: this request will never work.
       */
      readonly kind: 'connection' | 'temporary' | 'not_ready' | 'refused';
      readonly code: string;
    };

export interface ServerPort {
  /** The signed-in user (guest or email). */
  readonly userId: string;
  /** Adds rows. A row whose id the server already has is left exactly as it is. */
  addNew(
    table: 'practice_answers' | 'flashcard_reviews' | 'personal_cards',
    rows: readonly Row[],
  ): Promise<ServerAnswer>;
  /**
   * D82: adds question reports with a plain insert that returns nothing (the app may not read them).
   * A report the server already has is refused with code_23505; one over the daily limit with
   * report_limit.
   */
  addReports(rows: readonly Row[]): Promise<ServerAnswer>;
  /** Marks a personal card as removed, once. A card the server does not have is not an error. */
  removeCard(card: { readonly id: string; readonly deleted_at: string }): Promise<ServerAnswer>;
  /** Adds or updates attempts. Returns the ids stored: one ignored by its revision is missing (D61). */
  saveAttempts(rows: readonly Row[]): Promise<ServerAnswer>;
  /** Updates the user's profile row. Returns no row when its revision was ignored (D61). */
  saveProfile(row: Row): Promise<ServerAnswer>;
  read(
    table: 'attempts' | 'profiles',
    columns: string,
    ids: readonly string[],
  ): Promise<ServerAnswer>;
  /**
   * PROMPT 022: one page of the user's rows, oldest change first (D66), with their changed_at. `from`:
   * with an id, the rows after that one; without, every row changed at that time or later; null, all.
   * Simulations in progress are left out (D62).
   */
  readChanged(
    table: 'attempts' | 'practice_answers' | 'flashcard_reviews' | 'personal_cards',
    columns: string,
    from: ChangedFrom | null,
    limit: number,
  ): Promise<ServerAnswer>;
}

/** A place in the server's order. Both values are checked before they come here. */
export interface ChangedFrom {
  readonly at: string;
  readonly id: string | null;
}

/**
 * Codes that say the server's tables are not ready for this app version (a migration not applied
 * yet): unknown table or column, from PostgREST's cache or from Postgres.
 */
const NOT_READY_CODES = new Set(['PGRST204', 'PGRST205', '42P01', '42703']);
/**
 * The server's answer to a report over the daily limit (D82): its own SQLSTATE, which PostgREST answers
 * with HTTP 400, and this exact message. Nothing else is read as the limit.
 */
export const REPORT_LIMIT_SQLSTATE = 'PT400';
export const REPORT_LIMIT_MESSAGE = 'question_report_limit';
export const REPORT_LIMIT_CODE = 'report_limit';
/** A row the server already has (unique_violation). */
export const DUPLICATE_CODE = 'code_23505';

/** Timeout, too many requests, a session to refresh, and an address that is not there (yet). */
const TEMPORARY_STATUSES = new Set([401, 404, 408, 429]);

interface Response {
  readonly error: { readonly code?: string; readonly message?: string } | null;
  readonly status: number;
  readonly data: unknown;
}

export function serverAnswer({ error, status, data }: Response): ServerAnswer {
  if (error === null) return { ok: true, rows: Array.isArray(data) ? (data as unknown[]) : [] };
  if (status === 0) return { ok: false, kind: 'connection', code: 'no_connection' };
  const code = error.code ?? '';
  // Compared, never passed on: the message goes no further than this line.
  if (code === REPORT_LIMIT_SQLSTATE && error.message === REPORT_LIMIT_MESSAGE) {
    return { ok: false, kind: 'refused', code: REPORT_LIMIT_CODE };
  }
  const safeCode = /^[A-Za-z0-9]{1,20}$/.test(code)
    ? `code_${code.toLowerCase()}`
    : `http_${status}`;
  if (NOT_READY_CODES.has(code)) return { ok: false, kind: 'not_ready', code: safeCode };
  const temporary = status >= 500 || TEMPORARY_STATUSES.has(status);
  return { ok: false, kind: temporary ? 'temporary' : 'refused', code: safeCode };
}

/** Waits for one request and sorts its answer. */
export async function answered(request: PromiseLike<Response>): Promise<ServerAnswer> {
  try {
    return serverAnswer(await request);
  } catch {
    return { ok: false, kind: 'connection', code: 'no_connection' };
  }
}

/** retry(false): the sync has its own waiting times, and one try must stay one request. */
export function createServerPort(db: SupabaseClient, userId: string): ServerPort {
  return {
    userId,
    addNew: (table, rows) =>
      answered(
        db
          .from(table)
          .upsert([...rows], { onConflict: 'id', ignoreDuplicates: true })
          .retry(false),
      ),
    addReports: (rows) =>
      answered(
        db
          .from('question_reports')
          .insert([...rows])
          .retry(false),
      ),
    removeCard: ({ id, deleted_at }) =>
      answered(
        db
          .from('personal_cards')
          .update({ deleted_at })
          .eq('id', id)
          .is('deleted_at', null)
          .retry(false),
      ),
    saveAttempts: (rows) =>
      answered(
        db
          .from('attempts')
          .upsert([...rows], { onConflict: 'id' })
          .select('id')
          .retry(false),
      ),
    saveProfile: ({ id, ...changes }) =>
      answered(db.from('profiles').update(changes).eq('id', id).select('id').retry(false)),
    read: (table, columns, ids) =>
      answered(
        db
          .from(table)
          .select(columns)
          .in('id', [...ids])
          .retry(false),
      ),
    readChanged(table, columns, from, limit) {
      let query = db.from(table).select(`${columns},changed_at`).eq('user_id', userId);
      if (table === 'attempts') query = query.neq('status', 'in_progress');
      if (from !== null && from.id === null) query = query.gte('changed_at', from.at);
      if (from !== null && from.id !== null) {
        query = query.or(
          `changed_at.gt."${from.at}",and(changed_at.eq."${from.at}",id.gt.${from.id})`,
        );
      }
      return answered(
        query
          .order('changed_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(limit)
          .retry(false),
      );
    },
  };
}
