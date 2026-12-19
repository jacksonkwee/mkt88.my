/*
 * Read official jackpots on the VPS.
 *
 * Magnum's rendered result card shows the total prize pool once it has been
 * won. Its estPrizeAmounts endpoint carries the current Jackpot 1/2 amounts
 * shown to players, while results/latest carries the Jackpot Gold amounts.
 * Da Ma Cai needs a rendered page. Sports Toto's website rejects datacenter
 * requests with 403, but its own app API returns Jackpot1/Jackpot2 directly.
 */
const { chromium } = require("playwright");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const first = (text, re) => {
  const match = re.exec(text);
  return match ? match[1] : "";
};
const last = (text, re) => {
  const matches = [...text.matchAll(re)];
  return matches.length ? matches[matches.length - 1][1] : "";
};
const amount = (value) => String(value ?? "").replace(/^RM\s*/i, "").replace(/,/g, "").trim();

async function render(ctx, url) {
  const page = await ctx.newPage();
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(6000);
    const text = (await page.evaluate(() => document.body.innerText || "")).replace(/\n+/g, " ");
    return { status: response ? response.status() : 0, text };
  } catch (error) {
    return { status: 0, text: "", error: error.message.split("\n")[0] };
  } finally {
    await page.close();
  }
}

async function magnum() {
  try {
    const headers = { Accept: "application/json,text/plain,*/*", "User-Agent": UA, Referer: "https://www.magnum4d.my/" };
    const [estimateResponse, resultResponse] = await Promise.all([
      fetch("https://www.magnum4d.my/estPrizeAmounts", { headers, signal: AbortSignal.timeout(30000) }),
      fetch("https://www.magnum4d.my/results/latest", { headers, signal: AbortSignal.timeout(30000) }).catch(() => null),
    ]);
    if (!estimateResponse.ok) {
      return { status: estimateResponse.status, jp1: "", jp2: "", gold1: "", gold2: "", err: "estPrizeAmounts HTTP " + estimateResponse.status };
    }
    const estimate = await estimateResponse.json();
    let latest = {};
    if (resultResponse?.ok) {
      const result = await resultResponse.json();
      latest = Array.isArray(result) ? result[0] || {} : result || {};
    }
    return {
      status: 200,
      jp1: amount(estimate.EstJ4DAmt1),
      jp2: amount(estimate.EstJ4DAmt2),
      gold1: amount(latest.GoldJackpot1Amount),
      gold2: amount(latest.GoldJackpot2Amount),
      err: "",
    };
  } catch (error) {
    return { status: 0, jp1: "", jp2: "", gold1: "", gold2: "", err: error.message.split("\n")[0] };
  }
}

async function sportsToto() {
  try {
    const response = await fetch("https://api.sportstoto.com.my/api/v1/app/GetResults", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": UA },
      body: "{}",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      return { status: response.status, jp1: "", jp2: "", err: "GetResults HTTP " + response.status };
    }
    const data = await response.json();
    const latest = [...(data["4dResult"] || [])]
      .sort((a, b) => String(b.DrawDate).localeCompare(String(a.DrawDate)))[0];
    return {
      status: 200,
      jp1: latest?.Jackpot1 ? String(latest.Jackpot1) : "",
      jp2: latest?.Jackpot2 ? String(latest.Jackpot2) : "",
      drawNo: latest?.DrawNo || "",
      drawDate: String(latest?.DrawDate || "").slice(0, 10),
      err: "",
    };
  } catch (error) {
    return { status: 0, jp1: "", jp2: "", err: error.message.split("\n")[0] };
  }
}

(async () => {
  const browser = await chromium.launch({ args: ["--disable-blink-features=AutomationControlled"] });
  const ctx = await browser.newContext({
    viewport: { width: 1500, height: 950 },
    userAgent: UA,
    locale: "en-MY",
  });
  const result = {};

  result.magnum = await magnum();

  const damacai = await render(ctx, "https://www.damacai.com.my/");
  result.damacai = {
    status: damacai.status,
    jp1: last(damacai.text, /1\+3D Jackpot 1\s*RM\s*([\d,.]+)/g),
    jp2: last(damacai.text, /1\+3D Jackpot 2\s*RM\s*([\d,.]+)/g),
    jp3d: last(damacai.text, /3D Jackpot\s*RM\s*([\d,.]+)/g),
    err: damacai.error || "",
  };

  result.sportstoto = await sportsToto();

  console.log(JSON.stringify(result));
  await browser.close();
})().catch((error) => console.log(JSON.stringify({ error: error.message })));
