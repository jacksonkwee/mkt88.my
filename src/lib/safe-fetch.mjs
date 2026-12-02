const DEFAULT_REDIRECT_LIMIT = 3;

export class SafeFetchError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "SafeFetchError";
    this.status = status;
  }
}

function assertAllowed(url, allowedHosts, allowedProtocols) {
  if (!allowedProtocols.includes(url.protocol)) {
    throw new SafeFetchError("Upstream protocol is not allowed", 400);
  }
  if (allowedHosts && !allowedHosts.has(url.hostname.toLowerCase())) {
    throw new SafeFetchError("Upstream host is not allowed", 403);
  }
}

async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new SafeFetchError("Upstream response is too large", 502);
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new SafeFetchError("Upstream response is too large", 502);
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new SafeFetchError("Upstream response is too large", 502);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Fetch an upstream resource with a total deadline, redirect revalidation,
 * an exact host allowlist, and a hard response-size limit.
 */
export async function fetchLimited(rawUrl, options) {
  const {
    allowedHosts,
    allowedProtocols = ["https:"],
    headers,
    maxBytes,
    timeoutMs,
    redirectLimit = DEFAULT_REDIRECT_LIMIT,
  } = options;
  let url = new URL(rawUrl);
  const signal = AbortSignal.timeout(timeoutMs);

  for (let redirects = 0; redirects <= redirectLimit; redirects += 1) {
    assertAllowed(url, allowedHosts, allowedProtocols);
    const response = await fetch(url, {
      headers,
      redirect: "manual",
      cache: "no-store",
      signal,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new SafeFetchError("Upstream redirect has no location", 502);
      if (redirects === redirectLimit) throw new SafeFetchError("Too many upstream redirects", 502);
      url = new URL(location, url);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new SafeFetchError("Upstream returned " + response.status, 502);
    }

    return {
      bytes: await readLimited(response, maxBytes),
      contentType: response.headers.get("content-type") || "",
      finalUrl: url.toString(),
      ok: true,
      status: response.status,
    };
  }

  throw new SafeFetchError("Too many upstream redirects", 502);
}

export async function fetchTextLimited(rawUrl, options) {
  const result = await fetchLimited(rawUrl, options);
  return {
    ...result,
    text: new TextDecoder("utf-8").decode(result.bytes),
  };
}
