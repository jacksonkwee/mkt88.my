import assert from "node:assert/strict";
import { applySabahOfficial } from "../src/lib/sabah-board.mjs";

const officialBoard = {
  date: "26-12-2026 (Sat)",
  draw_no: "4296/26",
  first_prize: "5334",
  second_prize: "6556",
  third_prize: "2311",
  "consolation-1": "9944",
};
["9304", "5646", "----", "8115", "----", "1370", "----", "2150", "5460", "3801", "5379", "2857", "2136"]
  .forEach((value, i) => { officialBoard["special-" + (i + 1)] = value; });

const stale = { ...officialBoard };
["9304", "5646", "2150", "8115", "3801", "1370", "5460", "2150", "5460", "3801", "5379", "2857", "2136"]
  .forEach((value, i) => {
    stale["special-" + (i + 1)] = value;
    stale["special_number_" + (i + 1)] = value;
  });

const out = applySabahOfficial(stale, officialBoard);
for (let i = 1; i <= 13; i++) {
  assert.equal(out["special-" + i], officialBoard["special-" + i]);
  assert.equal(out["special_number_" + i], officialBoard["special-" + i]);
}
assert.equal(out["special-14"], "----");
assert.equal(out["special-15"], "----");
assert.equal(out["consolation_number_1"], "9944");
assert.equal(stale["special-3"], "2150");
console.log("Sabah official-hole contract OK");
