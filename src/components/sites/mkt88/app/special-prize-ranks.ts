export const SPECIAL_PRIZE_RANKS = ["1ST", "2ND", "3RD"] as const;
export const SPECIAL_PRIZE_MARK_CLASSES = [
  "table-1", "table-6", "table-8", "table-10",
  "table-13", "table-15", "table-16", "table-17",
] as const;

type SpecialPrizeRankInput = {
  prize: string[];
  special: string[];
  from?: string[];
  flags?: Record<string, string>;
};

function isBlankOrPromoted(value: string, prize: string): boolean {
  const text = value.trim();
  return !text || /^[-*]+$/.test(text) || text === prize;
}

/**
 * Locate the Special cells whose numbers became this draw's three main prizes.
 *
 * The official data names the source when it can. If an older snapshot does not
 * carry that name, the matching special number supplies the position; the last
 * fallback is the three empty Special slots once all three prizes are final.
 */
export function specialPrizeRanks({ prize, special, from, flags }: SpecialPrizeRankInput): Map<number, string> {
  const ranked = new Map<number, string>();
  const numbers = prize.slice(0, 3).map((value) => String(value || "").trim());
  if (numbers.length !== 3 || !numbers.every((value) => /^\d{4}$/.test(value)) || new Set(numbers).size !== 3) {
    return ranked;
  }

  const cells = special.slice(0, 13);
  const used = new Set<number>();
  const add = (index: number, rankIndex: number) => {
    if (
      index < 0 ||
      index >= cells.length ||
      used.has(index) ||
      [...ranked.values()].includes(SPECIAL_PRIZE_RANKS[rankIndex]) ||
      !isBlankOrPromoted(cells[index], numbers[rankIndex])
    ) return;
    ranked.set(index, SPECIAL_PRIZE_RANKS[rankIndex]);
    used.add(index);
  };

  for (let i = 0; i < 3; i++) {
    const raw = String(flags?.["__prizeSpecial" + (i + 1)] ?? flags?.["__prizeLetter" + (i + 1)] ?? "").trim().toUpperCase();
    const letterIndex = /^[A-M]$/.test(raw) ? "ABCDEFGHIJKLM".indexOf(raw) : -1;
    const flag = Number(raw);
    if (letterIndex >= 0) add(letterIndex, i);
    else if (Number.isInteger(flag) && flag >= 1 && flag <= 13) add(flag - 1, i);
  }
  for (let i = 0; i < 3; i++) {
    const letter = String(from?.[i] || "").trim().toUpperCase();
    if (/^[A-M]$/.test(letter)) add("ABCDEFGHIJKLM".indexOf(letter), i);
  }
  for (let i = 0; i < 3; i++) {
    add(cells.findIndex((_, index) => !used.has(index) && cells[index].trim() === numbers[i]), i);
  }
  for (let i = 0; i < 3; i++) {
    add(cells.findIndex((_, index) => !used.has(index) && isBlankOrPromoted(cells[index], numbers[i])), i);
  }
  return ranked;
}

export function markSpecialPrizeCells(card: Element, flags?: Record<string, string>, from?: string[]): void {
  const enabled = SPECIAL_PRIZE_MARK_CLASSES.some((cls) => card.classList.contains(cls));
  const tables = [...card.querySelectorAll("table")];
  const cells = [...(tables[1]?.querySelectorAll("td.lottery-number") || [])].slice(0, 13);
  const prizeCells = [...(tables[0]?.querySelectorAll("td.lottery-prize-number") || [])].slice(0, 3);
  const prize = ["first_prize", "second_prize", "third_prize"].map((id, index) => {
    const text = (card.querySelector('[data-id="' + id + '"]')?.textContent || prizeCells[index]?.textContent || "").trim();
    return text.match(/\d{4}/)?.[0] || text;
  });
  const ranked = enabled
    ? specialPrizeRanks({
        prize,
        special: cells.map((cell) => {
          const text = (cell.textContent || "").trim();
          return text.match(/\d{4}/)?.[0] || text;
        }),
        flags,
        from,
      })
    : new Map<number, string>();
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    const rank = ranked.get(index);
    if (!rank) {
      if (cell.hasAttribute("data-prize-rank")) cell.removeAttribute("data-prize-rank");
      continue;
    }
    if ((cell.textContent || "").trim() !== "----") cell.textContent = "----";
    if (cell.getAttribute("data-prize-rank") !== rank) cell.setAttribute("data-prize-rank", rank);
  }
}

export function hasSpecialPrizeMarks(cardClass: string): boolean {
  return cardClass.split(/\s+/).some((cls) => (SPECIAL_PRIZE_MARK_CLASSES as readonly string[]).includes(cls));
}
