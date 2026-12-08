import assert from "node:assert/strict";
import {
  issueLuckyDrawActivityToken,
  legacyLuckyDrawActivitySeconds,
  luckyDrawDeviceHash,
  nextLuckyDrawActivity,
  verifyLuckyDrawActivityToken,
} from "../src/lib/lucky-draw-activity.mjs";

process.env.ADMIN_SECRET = "s".repeat(32);
const hash = luckyDrawDeviceHash("device-0123456789abcdef");
const token = issueLuckyDrawActivityToken("2026-12", hash);
assert.ok(token);
assert.deepEqual(verifyLuckyDrawActivityToken(token, "2026-12"), {
  month: "2026-12",
  deviceHash: hash,
});
assert.equal(verifyLuckyDrawActivityToken(token + "x", "2026-12"), null);
assert.equal(verifyLuckyDrawActivityToken(token, "2026-11"), null);

assert.equal(nextLuckyDrawActivity(0, 0, 1000, 108000), 0);
assert.equal(nextLuckyDrawActivity(10, 1000, 31000, 108000), 40);
assert.equal(nextLuckyDrawActivity(10, 1000, 1000000, 108000), 85);
assert.equal(nextLuckyDrawActivity(108000, 1000, 31000, 108000), 108000);
assert.equal(legacyLuckyDrawActivitySeconds(60, 108000), 3600);
assert.equal(legacyLuckyDrawActivitySeconds(9999, 108000), 108000);
assert.equal(legacyLuckyDrawActivitySeconds(-1, 108000), 0);

console.log("Lucky draw activity: signed device token, legacy migration and server-side time checks passed.");
