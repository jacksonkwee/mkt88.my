const DASH = "----";

/**
 * Toto's live page uses 13 A-M boxes with holes where the top prizes were
 * picked, while the official archive compacts the ten specials into 1..10.
 * The full snapshot owns that grid; the fast lane may only refresh headlines.
 */
export function stableTotoHeadlines(cards) {
  const out = { ...(cards || {}) };
  const board = out["table-6"];
  if (board) {
    out["table-6"] = {
      date: board.date || "",
      draw_no: board.draw_no || DASH,
      first_prize: board.first_prize || DASH,
      second_prize: board.second_prize || DASH,
      third_prize: board.third_prize || DASH,
    };
  }
  delete out["table-7"];
  return out;
}
