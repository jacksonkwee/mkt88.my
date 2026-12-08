import { createSign, createHash } from "crypto";

/**
 * Firebase Cloud Messaging, without pulling in the Admin SDK.
 *
 * The site runs on Vercel, so everything here is plain REST with a service
 * account JSON: it signs a JWT, swaps it for an access token and uses that for
 * both FCM (the push) and Firestore (the device list). Nothing is cached across
 * instances except the access token, which is fetch-on-demand anyway.
 *
 * With no FIREBASE_SERVICE_ACCOUNT in the environment every function here is a
 * quiet no-op, so the site behaves exactly as before until the Firebase project
 * is connected.
 */

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore";

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!raw) return null;
  try {
    // Accept the file as-is or base64-encoded - env values with newlines are
    // awkward to paste into a dashboard.
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const j = JSON.parse(text) as ServiceAccount;
    if (!j.project_id || !j.client_email || !j.private_key) return null;
    return { ...j, private_key: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function pushConfigured(): boolean {
  return serviceAccount() !== null;
}

/**
 * What the running deployment can see about FIREBASE_SERVICE_ACCOUNT.
 *
 * Deliberately carries no secret - only whether a value is there at all, how
 * long it is, whether it is JSON or base64, whether it parsed, and which
 * project it belongs to. That is enough to tell "the variable never reached
 * this deployment" apart from "the value was pasted wrong", which are the two
 * ways the push stays switched off.
 */
export function pushDiagnostics(): { present: boolean; length?: number; kind?: string; parsed?: boolean; project?: string; error?: string } {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (!raw) return { present: false };
  let error = "";
  let parsed: ServiceAccount | null = null;
  try {
    const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const j = JSON.parse(text) as Partial<ServiceAccount>;
    const missing = (["project_id", "client_email", "private_key"] as const).filter((k) => !j[k]);
    if (missing.length) error = "missing " + missing.join(", ");
    else parsed = { project_id: j.project_id!, client_email: j.client_email!, private_key: j.private_key! };
  } catch (e) {
    error = (e as Error).message.slice(0, 120);
  }
  return {
    present: true,
    length: raw.length,
    kind: raw.startsWith("{") ? "json" : "base64",
    parsed: !!parsed,
    project: parsed?.project_id,
    ...(error ? { error } : {}),
  };
}

let cachedToken: { value: string; expires: number } | null = null;

/** The OAuth2 access token a service account is worth. */
async function accessToken(sa: ServiceAccount): Promise<string | null> {
  if (cachedToken && cachedToken.expires > Date.now() + 60000) return cachedToken.value;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = b64({ alg: "RS256", typ: "JWT" }) + "." +
    b64({ iss: sa.client_email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  try {
    const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + signature }),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) return null;
    cachedToken = { value: j.access_token, expires: Date.now() + (j.expires_in || 3600) * 1000 };
    return j.access_token;
  } catch {
    return null;
  }
}

/** A stable document id for a device token. */
export function tokenKey(token: string): string {
  return createHash("sha1").update(token).digest("hex");
}

const db = (sa: ServiceAccount) => `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;

/** Read one Firestore document, or null. */
export async function firestoreGet<T>(path: string): Promise<T | null> {
  const sa = serviceAccount();
  if (!sa) return null;
  const token = await accessToken(sa);
  if (!token) return null;
  try {
    const res = await fetch(`${db(sa)}/${path}`, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Read one Firestore document as plain string fields. */
export async function firestoreGetFields(path: string): Promise<Record<string, string> | null> {
  const doc = await firestoreGet<FirestoreDoc>(path);
  if (!doc) return null;
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(doc.fields || {})) {
    if (typeof value.stringValue === "string") fields[key] = value.stringValue;
  }
  return fields;
}

/**
 * Read a document together with the revision needed for a safe compare-and-set.
 * Activity accounting must never turn two overlapping heartbeats into extra time.
 */
export async function firestoreGetFieldsSnapshot(
  path: string
): Promise<{ fields: Record<string, string>; updateTime: string } | null> {
  const sa = serviceAccount();
  if (!sa) return null;
  const token = await accessToken(sa);
  if (!token) return null;
  try {
    const res = await fetch(`${db(sa)}/${path}`, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as FirestoreDoc;
    if (!doc.updateTime) return null;
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(doc.fields || {})) {
      if (typeof value.stringValue === "string") fields[key] = value.stringValue;
    }
    return { fields, updateTime: doc.updateTime };
  } catch {
    return null;
  }
}

/** Read every document in a Firestore collection (string fields only). */
export async function firestoreList(collection: string): Promise<{ id: string; fields: Record<string, string> }[]> {
  const sa = serviceAccount();
  if (!sa) return [];
  const token = await accessToken(sa);
  if (!token) return [];
  const out: { id: string; fields: Record<string, string> }[] = [];
  let pageToken = "";
  for (let page = 0; page < 40; page++) {
    const url = `${db(sa)}/${collection}?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    let json: { documents?: FirestoreDoc[]; nextPageToken?: string };
    try {
      const res = await fetch(url, {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) break;
      json = (await res.json()) as typeof json;
    } catch {
      break;
    }
    for (const doc of json.documents || []) {
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(doc.fields || {})) {
        if (typeof value.stringValue === "string") fields[key] = value.stringValue;
      }
      const id = (doc.name || "").split("/").pop() || "";
      if (id) out.push({ id, fields });
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return out;
}

/** Create or replace one Firestore document (plain string fields). */
export async function firestorePut(path: string, fields: Record<string, string>): Promise<boolean> {
  const sa = serviceAccount();
  if (!sa) return false;
  const token = await accessToken(sa);
  if (!token) return false;
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) };
  try {
    const res = await fetch(`${db(sa)}/${path}`, {
      method: "PATCH",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Write the document only if nothing else has written it since `updateTime`.
 *
 * Vercel runs several instances and every open app polls, so two of them can
 * notice the same new draw in the same second and both send its reminder. This
 * compare-and-set means exactly one wins the write; the loser gets a
 * failed-precondition answer and stays quiet. Pass null for updateTime when the
 * document does not exist yet.
 */
export async function firestorePutIfUnchanged(
  path: string,
  fields: Record<string, string>,
  updateTime: string | null
): Promise<boolean> {
  const sa = serviceAccount();
  if (!sa) return false;
  const token = await accessToken(sa);
  if (!token) return false;
  const name = `projects/${sa.project_id}/databases/(default)/documents/${path}`;
  const body = {
    writes: [{
      update: {
        name,
        fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])),
      },
      currentDocument: updateTime ? { updateTime } : { exists: false },
    }],
  };
  try {
    const res = await fetch(`${db(sa)}:commit`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function firestoreDelete(path: string): Promise<void> {
  const sa = serviceAccount();
  if (!sa) return;
  const token = await accessToken(sa);
  if (!token) return;
  try {
    await fetch(`${db(sa)}/${path}`, { method: "DELETE", headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(6000) });
  } catch { /* nothing to do */ }
}

type FirestoreDoc = {
  name?: string;
  updateTime?: string;
  fields?: Record<string, { stringValue?: string }>;
};

/** Every registered device: doc id, push token, and the language it chose. */
export async function registeredDevices(): Promise<{ id: string; token: string; lang: string; alerts: string }[]> {
  const sa = serviceAccount();
  if (!sa) return [];
  const token = await accessToken(sa);
  if (!token) return [];
  const out: { id: string; token: string; lang: string; alerts: string }[] = [];
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    const url = `${db(sa)}/devices?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    let json: { documents?: FirestoreDoc[]; nextPageToken?: string };
    try {
      const res = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!res.ok) break;
      json = (await res.json()) as typeof json;
    } catch {
      break;
    }
    for (const d of json.documents || []) {
      const id = (d.name || "").split("/").pop() || "";
      const t = d.fields?.token?.stringValue || "";
      if (id && t) {
        out.push({
          id,
          token: t,
          lang: d.fields?.lang?.stringValue || "en",
          // Anything that is not an explicit "0" is treated as switched on, so
          // phones registered before the switch existed keep receiving pushes.
          alerts: d.fields?.alerts?.stringValue || "1",
        });
      }
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return out;
}

/**
 * Send one notification to each token.
 *
 * A token FCM answers 404 / UNREGISTERED for is dead (the app was uninstalled,
 * or the token rotated), so it is reported back and the caller deletes it.
 */
export async function sendToTokens(
  devices: { id: string; token: string }[],
  title: string,
  body: string,
  url = "/"
): Promise<{ sent: number; dead: string[] }> {
  const sa = serviceAccount();
  if (!sa || !devices.length) return { sent: 0, dead: [] };
  const token = await accessToken(sa);
  if (!token) return { sent: 0, dead: [] };
  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: d.token,
            notification: { title, body },
            data: { url },
            android: { priority: "high", notification: { channel_id: "mkt88-live-draw", sound: "default" } },
          },
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) { sent++; return; }
      if (res.status === 404) dead.push(d.id);
      else {
        const t = await res.text().catch(() => "");
        if (/UNREGISTERED|registration-token-not-registered/i.test(t)) dead.push(d.id);
      }
    } catch { /* a push that fails is retried on the next draw */ }
  }));
  return { sent, dead };
}
