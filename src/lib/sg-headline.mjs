const DASH = "----";
const fourDigits = (value) => /^\d{4}$/.test(String(value || "").trim()) ? String(value).trim() : DASH;

/** A partial Singapore board is live as soon as any prize group has a number. */
export function sgBoardHasAnyNumber(board) {
  if (!board) return false;
  return [
    "first_prize", "second_prize", "third_prize",
    ...Array.from({ length: 15 }, (_, i) => "special-" + (i + 1)),
    ...Array.from({ length: 10 }, (_, i) => "consolation-" + (i + 1)),
  ].some((key) => /^\d{4}$/.test(String(board[key] || "").trim()));
}

/** True when a live board contains starter or consolation details, not just a headline. */
export function sgBoardHasDetailNumbers(board) {
  if (!board) return false;
  return [
    ...Array.from({ length: 15 }, (_, i) => "special-" + (i + 1)),
    ...Array.from({ length: 10 }, (_, i) => "consolation-" + (i + 1)),
  ].some((key) => /^\d{4}$/.test(String(board[key] || "").trim()));
}

/**
 * Remove unfinished-draw placeholders before a Singapore board is published.
 *
 * The upstream feeds fill unrevealed slots with animation values, which can
 * repeat numbers that were already shown in another slot. A repeat inside one
 * prize grid is not a final Singapore result; clear that whole grid until the
 * next payload has the real values. Keep the date, main prizes and the other
 * grid so the live draw can still advance while that happens.
 */
export function sgBoardSanitized(board) {
  if (!board) return null;
  const out = { ...board };
  for (const key of ["first_prize", "second_prize", "third_prize"]) {
    out[key] = fourDigits(out[key]);
  }
  const cleanGroup = (prefix, count, slots) => {
    const values = Array.from({ length: count }, (_, i) => fourDigits(out[prefix + (i + 1)]));
    const drawn = values.filter((value) => value !== DASH);
    const unique = new Set(drawn).size === drawn.length;
    for (let i = 1; i <= slots; i++) {
      out[prefix + i] = unique && i <= count ? values[i - 1] : DASH;
    }
  };
  cleanGroup("special-", 10, 15);
  cleanGroup("consolation-", 10, 10);
  return out;
}

/**
 * The fast Singapore stream is a headline feed, not a complete result board.
 *
 * live4d.sg empties its detail list after the draw and leaves only the 1st
 * prize in `flag`. Any starter numbers it exposed before that point can be
 * incomplete or out of order. Expose only the headline fields here; the full
 * snapshot owns 2nd, 3rd, starter and consolation values.
 *
 * Do not emit today's date when there is no first prize yet. That turned a
 * live partial board into an all-dash card and hid the numbers it had.
 */
export function sgHeadlineCard(board) {
  if (!board || !board.date) return null;
  const first = fourDigits(board.first_prize);
  if (first === DASH) return null;

  const card = {
    date: board.date,
    draw_no: DASH,
    first_prize: first,
    second_prize: DASH,
    third_prize: DASH,
  };
  for (let i = 1; i <= 15; i++) card["special-" + i] = DASH;
  for (let i = 1; i <= 10; i++) card["consolation-" + i] = DASH;
  return card;
}
