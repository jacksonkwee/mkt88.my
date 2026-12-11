const DEVICE_KEY = "mkt_lucky_device_id";

export type LuckyDrawActivitySession = {
  token: string;
  minutes: number;
};

export function luckyDrawDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY) || "";
    if (/^[A-Za-z0-9_-]{16,128}$/.test(saved)) return saved;
  } catch {
    /* storage may be unavailable */
  }

  const generated = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const id = generated.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128);
  try {
    localStorage.setItem(DEVICE_KEY, id);
  } catch {
    /* storage may be unavailable */
  }
  return id;
}

export async function luckyDrawActivitySession(
  token?: string,
  legacyMinutes = 0,
): Promise<LuckyDrawActivitySession> {
  const tokenPayload = token
    ? { token, ...(legacyMinutes > 0 ? { legacyMinutes } : {}) }
    : { deviceId: luckyDrawDeviceId(), ...(legacyMinutes > 0 ? { legacyMinutes } : {}) };
  const send = async (payload: object) => {
    const response = await fetch("/api/lucky-draw/activity", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mkt88-app": "1",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({})) as {
      ok?: boolean;
      token?: string;
      minutes?: number;
    };
    return { response, result };
  };

  let { response, result } = await send(tokenPayload);
  if (token && response.status === 401) {
    // A token can become invalid when the deployment signing secret rotates.
    // The device id still points at the same Firestore record, so recover it.
    ({ response, result } = await send({
      deviceId: luckyDrawDeviceId(),
      ...(legacyMinutes > 0 ? { legacyMinutes } : {}),
    }));
  }
  if (!response.ok || !result.ok || !result.token) throw new Error("activity unavailable");
  return {
    token: result.token,
    minutes: Math.max(0, Math.floor(Number(result.minutes) || 0)),
  };
}
