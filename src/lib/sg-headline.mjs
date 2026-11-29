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
