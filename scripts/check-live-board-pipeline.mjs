import assert from "node:assert/strict";
import { finalizeAuthoritativeBoards } from "../src/lib/live-board-finalize.mjs";

const untouched = {
  "table-1": { date: "27-12-2026 (Sun)", first_prize: "1234" },
  "table-6": { date: "27-12-2026 (Sun)", first_prize: "2402" },
  "table-8": { date: "27-12-2026 (Sun)", first_prize: "7581" },
};
const sabahOfficial = {
  date: "26-12-2026 (Sat)",
  first_prize: "5334", second_prize: "6556", third_prize: "2311",
  "special-1": "9304", "special-2": "5646", "special-3": "----",
  "special-4": "8115", "special-5": "----", "special-6": "1370",
  "special-7": "----", "special-8": "2150", "special-9": "5460",
  "special-10": "3801", "special-11": "5379", "special-12": "2857", "special-13": "2136",
  "consolation-1": "9944",
};
const sgLive = {
  date: "27-12-2026 (Sun)", draw_no: "5580",
  first_prize: "----", second_prize: "----", third_prize: "----",
  "special-1": "----", "special-2": "----", "special-3": "----", "special-4": "----",
  "special-5": "1507", "special-6": "9912", "special-7": "6956",
  "special-8": "0557", "special-9": "4914", "special-10": "9484",
  "consolation-1": "5997",
};
const nineOfficial = {
  date: "27-12-2026 (Sun)",
  "special-1": "----", "special-2": "1234", "special-3": "----",
};
const cards = {
  ...untouched,
  "table-10": { date: sabahOfficial.date, "special-3": "2150", "special-5": "3801", "special-7": "5460" },
  "table-10-lotto": { date: sabahOfficial.date, "special-3": "2150", "special_number_3": "2150" },
  "table-11": { date: sgLive.date, "special-1": "9484", "special-2": "4914", "special-3": "0557", "special-4": "6956", "special-5": "9912" },
  "table-17": { date: nineOfficial.date, "special-1": "1234", "special-2": "1234", "special-3": "5555" },
};

finalizeAuthoritativeBoards(cards, { sabah: sabahOfficial, sgLive, nine: nineOfficial });

assert.equal(cards["table-10"]["special-3"], "----");
assert.equal(cards["table-10"]["special-5"], "----");
assert.equal(cards["table-10"]["special-7"], "----");
assert.equal(cards["table-10"]["special_number_3"], "----");
assert.equal(cards["table-10-lotto"]["special_number_3"], "----");
assert.deepEqual(cards["table-11"], sgLive);
assert.equal(cards["table-17"]["special-1"], "----");
assert.equal(cards["table-17"]["special-3"], "----");
assert.deepEqual(cards["table-1"], untouched["table-1"]);
assert.deepEqual(cards["table-6"], untouched["table-6"]);
assert.deepEqual(cards["table-8"], untouched["table-8"]);
console.log("Live board final authority pipeline OK");
