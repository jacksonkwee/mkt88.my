import assert from "node:assert/strict";
import { stableTotoHeadlines } from "../src/lib/toto-headline.mjs";

const liveBoard = {
  date: "26-12-2026 (Sat)",
  draw_no: "6230/26",
  first_prize: "2402",
  second_prize: "9253",
  third_prize: "0326",
  "special-1": "7305",
  "special-2": "----",
  "special-3": "6582",
  "special-11": "4209",
  "special-13": "1194",
  zodiac: "goat",
};
const sg = { date: "20-12-2026 (Sun)", first_prize: "0707" };
const input = { "table-6": liveBoard, "table-7": { d5_number_1: "12345" }, "table-11": sg };
const out = stableTotoHeadlines(input);

assert.deepEqual(out["table-6"], {
  date: "26-12-2026 (Sat)",
  draw_no: "6230/26",
  first_prize: "2402",
  second_prize: "9253",
  third_prize: "0326",
});
assert.equal(out["table-7"], undefined);
assert.deepEqual(out["table-11"], sg);
assert.equal(input["table-6"]["special-1"], "7305");
console.log("Toto headline layout contract OK");
