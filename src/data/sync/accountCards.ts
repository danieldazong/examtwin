import type { ServerPort } from '../backend/serverPort';
import type { PersonalCard } from '../repositories/flashcardRepository';
import { PAGE_SIZE } from './download';
import { CARD_COLUMNS, changeMark, parseServerCard } from './serverRows';

/*
 * D81: before guest progress is added to an account, every card the account has, page by page in the
 * server's order (D66), so that a guest card for the same question can be dropped. Removed cards and
 * rows this app cannot read are left out. Null when any page could not be read: then nothing is merged.
 */
export async function readAccountCards(port: ServerPort): Promise<PersonalCard[] | null> {
  const cards: PersonalCard[] = [];
  let from: { readonly at: string; readonly id: string } | null = null;
  for (;;) {
    const page = await port.readChanged('personal_cards', CARD_COLUMNS, from, PAGE_SIZE);
    if (!page.ok) return null;
    for (const row of page.rows) {
      const copy = parseServerCard(row);
      if (copy !== null && !copy.removed) cards.push(copy.card);
    }
    if (page.rows.length < PAGE_SIZE) return cards;
    const mark = changeMark(page.rows.at(-1));
    // Without a place to go on from, the next page could repeat this one forever.
    if (mark === null) return null;
    from = mark;
  }
}
