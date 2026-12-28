/**
 * Pure helpers for allocation-key shares.
 *
 * A share is a fraction (0.7) of what the grid shows as a percentage (70 %). Whether shares add up,
 * and to what, is for the regulator's rules in the backend (`KeyConformityService`).
 */

/**
 * A share as the grid's percent text: 0.07 → `7%`, 1/7 → `14.2857%`.
 *
 * Rounds to four decimals to drop the binary noise of `share * 100`. Keeps a dot decimal and no
 * locale formatting, because the cell editor parses this text back (`parseShare`). Only the
 * display is rounded; the share itself is submitted unchanged.
 */
export function formatShare(share: number): string {
  return `${Number((share * 100).toFixed(4))}%`;
}

/**
 * A typed percentage as a share: `33,5`, `33.5` and `33.5 %` are 0.335. A negative one is kept, so
 * that the key's status can say what is wrong with it.
 *
 * @returns null when the text is not a percentage.
 */
export function parseShare(text: string | null | undefined): number | null {
  const typed = (text ?? '').replace(/[%\s]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(typed)) return null;
  return parseFloat(typed) / 100;
}
