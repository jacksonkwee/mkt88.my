import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseDamacaiJackpots } = require("../deploy/hostinger/mkt88-jackpot-capture.cjs");

assert.deepEqual(
  parseDamacaiJackpots({
    "1+3DJackpot1": "12,480,413.20",
    "1+3DJackpot2": "424,994.90",
    "3DJackpot": "789,166.60",
  }),
  { jp1: "12480413.20", jp2: "424994.90", jp3d: "789166.60" }
);

assert.deepEqual(parseDamacaiJackpots({}), { jp1: "", jp2: "", jp3d: "" });

console.log("Jackpot capture contract OK");
