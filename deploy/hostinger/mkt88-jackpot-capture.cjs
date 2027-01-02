/*
 * Read official jackpots on the VPS.
 *
 * Magnum's rendered result card shows the total prize pool once it has been
 * won. Its estPrizeAmounts endpoint carries the current Jackpot 1/2 amounts
 * shown to players, while results/latest carries the Jackpot Gold amounts.
 * Da Ma Cai's live-draw page reads DrawResult.json from Azure Blob storage.
 * That file carries the current amounts directly, so it does not depend on
 * the operator's page layout. Sports Toto's website rejects datacenter
 * requests with 403, but its own app API returns Jackpot1/Jackpot2 directly.
 */
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const amount = (value) => String(value ?? "").replace(/^RM\s*/i, "").replace(/,/g, "").trim();

const DAMACAI_JSON =
  "https://prddmcremt1.blob.core.windows.net/drawresult/DrawResult.json" +
  "?st=2018-05-24T09%3A54%3A31Z&se=2028-05-25T09%3A54%3A00Z&sp=rl&sv=2017-07-29&sr=b" +
  "&sig=inT8KHVV3QpYI7e7X0ZQ%2BNX%2BlboBg%2Fs%2FX9GTfUhfRGo%3D";

function parseDamacaiJackpots(data) {
  const source = data && typeof data === "object" ? data : {};
  return {
    jp1: amount(source["1+3DJackpot1"]),
    jp2: amount(source["1+3DJackpot2"]),
    jp3d: amount(source["3DJackpot"]),
  };
}

async function damacai() {
  try {
    const response = await fetch(DAMACAI_JSON, {
      headers: { Accept: "application/json,text/plain,*/*", "User-Agent": UA },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      return { status: response.status, jp1: "", jp2: "", jp3d: "", err: "DrawResult HTTP " + response.status };
    }
    const data = await response.json();
    return { status: 200, ...parseDamacaiJackpots(data), err: "" };
  } catch (error) {
    return { status: 0, jp1: "", jp2: "", jp3d: "", err: error.message.split("\n")[0] };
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

async function main() {
  const [magnumResult, damacaiResult, totoResult] = await Promise.all([magnum(), damacai(), sportsToto()]);
  console.log(JSON.stringify({ magnum: magnumResult, damacai: damacaiResult, sportstoto: totoResult }));
}

if (require.main === module) {
  main().catch((error) => console.log(JSON.stringify({ error: error.message })));
}

module.exports = { parseDamacaiJackpots };
