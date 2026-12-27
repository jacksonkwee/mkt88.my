import { applySabahOfficial } from "./sabah-board.mjs";

function dayOf(value) {
  const match = /(\d{2})-(\d{2})-(\d{4})/.exec(String(value || ""));
  return match ? Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])) : 0;
}

function sameDraw(a, b) {
  const da = dayOf(a?.date);
  return !!da && da === dayOf(b?.date);
}

/**
 * Final authority pass for live boards that were already reconciled through
 * the generic cache merge. The cache is allowed to fill missing values, but it
 * must never undo an official hole, a structured live layout or a final
 * archive board once those are for the draw currently shown.
 */
export function finalizeAuthoritativeBoards(cards, rules) {
  if (rules.sabah) {
    for (const cls of ["table-10", "table-10-lotto"]) {
      const current = cards[cls];
      if (current && sameDraw(current, rules.sabah)) {
        cards[cls] = applySabahOfficial(current, rules.sabah);
      }
    }
  }
  if (rules.sgLive) {
    const current = cards["table-11"];
    if (current && sameDraw(current, rules.sgLive)) {
      cards["table-11"] = { ...rules.sgLive };
    }
  }
  if (rules.nine) {
    const current = cards["table-17"];
    if (current && sameDraw(current, rules.nine)) {
      cards["table-17"] = { ...current, ...rules.nine };
    }
  }
  return cards;
}
