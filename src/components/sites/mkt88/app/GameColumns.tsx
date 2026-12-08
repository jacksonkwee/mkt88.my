"use client";

import LotteryCard, { type LotteryCardData } from "./LotteryCard";
import cardsRaw from "./cards-data.json";
import lottoRaw from "./lotto-data.json";
import { EAST_CARDS } from "./east-cards";
import { useDrawOrder } from "./use-draw-order";
import { hariNightFirst, perdanaNightFirst } from "./draw-order";
import { overridesFor, useSnap } from "./use-live-snapshot";
import { splitSixCard } from "./six-split";

const allCards = [
  ...((cardsRaw as unknown as { cards: LotteryCardData[] }).cards || []),
  ...((lottoRaw as unknown as { cards: LotteryCardData[] }).cards || []),
  ...EAST_CARDS,
];
const byId = new Map<string, LotteryCardData>(allCards.map((c) => [c.id, c]));

function slotOf(key: string): number {
  if (key.includes("-1930")) return 2;
  if (key.includes("-1530")) return 1;
  return 0;
}

/**
 * The three east games take a wider column.
 *
 * Sabah 88, Cash Sweep and Sandakan carry the operator's extra boards, and in
 * the narrow third-of-a-page column their numbers came out cramped. They take
 * two thirds of the page instead (11 Oct 2026), on their own pages and on the
 * East 4D page that lists all three - both render the same card, so both are
 * the same size, and the number columns get the room they need.
 */
const EAST_GAME = /^table-(8|9|10)\b/;

/**
 * Desktop result columns for one game.
 * A 6D card always sits directly under its own 4D card, and the two-draw
 * games (Perdana / Lucky HariHari) put the draw whose result is out on the left.
 */
export default function GameColumns({ ids, snap: serverSnap, wide, hideLogos }: { ids: string[]; snap?: unknown; wide?: boolean; hideLogos?: boolean }) {
  const clockNight = useDrawOrder();
  const ctxSnap = useSnap();
  /*
   * The live copy, not the one the page was rendered with.
   *
   * `serverSnap` never changes after the page loads, so the pager kept the
   * draw order it was opened with: at 3:30pm Perdana and HariHari still showed
   * the 7:30 draw on top while the 3:30 draw was being revealed, even though a
   * fresh page load ordered them correctly (reported 17 Oct 2026). useSnap()
   * follows the boot script's live snapshot, so the order moves with the draw.
   */
  const liveSnap = ctxSnap && ctxSnap.cards && Object.keys(ctxSnap.cards).length ? ctxSnap : null;
  const snap = liveSnap || (serverSnap as ReturnType<typeof useSnap>) || ctxSnap;
  // Perdana and HariHari put the draw whose result is actually out on top.
  const night = ids.some((id) => id.startsWith("table-16"))
    ? perdanaNightFirst(snap, clockNight)
    : ids.some((id) => id.startsWith("table-15"))
      ? hariNightFirst(snap, clockNight)
      : clockNight;

  const cols: { key: string; items: LotteryCardData[] }[] = [];
  for (const id of ids) {
    const stored = byId.get(id);
    if (!stored) continue;
    const { result, jp, sixPlus } = splitSixCard(stored);
    const base = id.replace(/-6d$/, "");
    // The draw's jackpot card belongs in the same column as the draw itself.
    // Giving it a column of its own put Perdana / Lucky HariHari into four
    // columns for two draw times, so the 7:30PM jackpot wrapped onto a row of
    // its own instead of sitting beside the 3:30PM draw.
    let col = cols.find((x) => x.key === base);
    if (!col) {
      col = { key: base, items: [] };
      cols.push(col);
    }
    col.items.push(result);
    // Nine Lotto 6+1D sits directly under the 6D result, above the 6D JP card.
    if (sixPlus) col.items.push(sixPlus);
    if (jp) col.items.push(jp);
  }

  // When a game has both draw times, the active one goes first.
  const hasBoth = cols.some((c) => slotOf(c.key) === 1) && cols.some((c) => slotOf(c.key) === 2);
  if (hasBoth) {
    cols.sort((a, b) => (night ? slotOf(b.key) - slotOf(a.key) : slotOf(a.key) - slotOf(b.key)));
  }

  return (
    <div className="row">
      {cols.map((col) => (
        <div key={col.key} className={"col-12 col-sm-12 col-md-6 mt-2 px-1 " + (wide && EAST_GAME.test(col.key) ? "col-lg-8 mkt-east-col" : "col-lg-4")}>
          {col.items.map((c, i) => (
            <div key={c.id} className={i > 0 ? "mt-3" : ""}>
              <LotteryCard card={c} {...overridesFor(snap, c.id, c.cardCls)} hideLogo={hideLogos} copyAt={snap.at} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}



