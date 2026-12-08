import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { sanitizeResultHtml } from "../src/lib/sanitize-result-html.mjs";
import { fetchLimited } from "../src/lib/safe-fetch.mjs";
import { manualRefreshAuthorized, secureEqual, takeRateLimit } from "../src/lib/request-security.mjs";

const dirty = `
  <div id="table-1" class="card outer-box table-1">
    <img src="https://example.com/logo.png" alt="logo" onerror="alert(1)">
    <a href="javascript:alert(1)" onclick="alert(2)">bad</a>
    <span data-id="first_prize" data-letter="A">1234</span>
    <script>alert(3)</script>
    <iframe src="https://example.com"></iframe>
    <svg onload="alert(4)"></svg>
  </div>
`;
const clean = sanitizeResultHtml(dirty);
assert.match(clean, /data-id="first_prize"/);
assert.match(clean, /class="card outer-box table-1"/);
assert.doesNotMatch(clean, /script|iframe|svg|onerror|onclick|javascript:/i);
assert.match(clean, /loading="lazy"/);

assert.equal(secureEqual("same secret", "same secret"), true);
assert.equal(secureEqual("same secret", "different"), false);

const request = new Request("https://example.test", {
  headers: { "x-forwarded-for": "198.51.100.10" },
});
assert.equal(takeRateLimit(request, "test", 1, 60_000).ok, true);
assert.equal(takeRateLimit(request, "test", 1, 60_000).ok, false);

const liveProxy = await readFile(new URL("../src/app/api/live/route.ts", import.meta.url), "utf8");
assert.match(liveProxy, /text\/plain; charset=utf-8/);
assert.doesNotMatch(liveProxy, /text\/html/);

const luckyEntry = await readFile(new URL("../src/app/api/lucky-draw/entry/route.ts", import.meta.url), "utf8");
assert.match(luckyEntry, /verifyLuckyDrawActivityToken/);
assert.match(luckyEntry, /verifiedSeconds/);
assert.doesNotMatch(luckyEntry, /browsingMinutes\?:\s*number|body\.browsingMinutes/);

const key = "m".repeat(32);
process.env.MANUAL_REFRESH_KEY = key;
assert.equal(manualRefreshAuthorized(new Request("https://example.test", {
  headers: { "x-mkt88-manual-key": key },
})), true);
assert.equal(manualRefreshAuthorized(new Request("https://example.test", {
  headers: { "x-mkt88-manual-key": "wrong" },
})), false);

await assert.rejects(
  fetchLimited("http://127.0.0.1/", {
    allowedProtocols: ["https:"],
    maxBytes: 64,
    timeoutMs: 100,
  }),
  /protocol is not allowed/
);

const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => new Response(null, {
    status: 302,
    headers: { location: "http://internal.test/private" },
  });
  await assert.rejects(
    fetchLimited("https://allowed.test/page", {
      allowedHosts: new Set(["allowed.test"]),
      maxBytes: 1024,
      timeoutMs: 1000,
    }),
    /protocol is not allowed/
  );

  globalThis.fetch = async () => new Response(new Uint8Array(65), { status: 200 });
  await assert.rejects(
    fetchLimited("https://allowed.test/page", {
      allowedHosts: new Set(["allowed.test"]),
      maxBytes: 64,
      timeoutMs: 1000,
    }),
    /response is too large/
  );
} finally {
  globalThis.fetch = realFetch;
}

console.log("Security control checks passed.");
