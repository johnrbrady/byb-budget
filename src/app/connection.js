// ─────────────────────────────────────────────────────────────────────────────
// Where the phone app's /api requests go.
//
// The screens call fetch("/api/...") exactly as they do on the web. In the
// phone app there is no server at "/", so this wraps fetch once at start-up:
//   - "server" mode sends /api requests to the household's own BYB! server
//     (a TrueNAS address, usually reached through Tailscale);
//   - "phone" mode answers them on the device (localApi.js).
// Everything that is not an /api request passes through untouched.
// ─────────────────────────────────────────────────────────────────────────────

const MODE_KEY = "byb_app_connection";

/** @returns {{ mode: "phone" } | { mode: "server", url: string } | null} */
export function readConnection() {
  try {
    const raw = JSON.parse(localStorage.getItem(MODE_KEY) || "null");
    if (raw?.mode === "phone") return { mode: "phone" };
    if (raw?.mode === "server" && typeof raw.url === "string" && raw.url) return { mode: "server", url: raw.url };
  } catch { /* unreadable: treat as not chosen */ }
  return null;
}

export function writeConnection(connection) {
  try { localStorage.setItem(MODE_KEY, JSON.stringify(connection)); } catch { /* storage full or blocked */ }
}

// Switching mode or server must never carry a sign-in from one household into
// another, so the sign-in keys go with it.
export function clearConnection() {
  try {
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem("byb_token");
    localStorage.removeItem("byb_user");
  } catch { /* ignore */ }
}

/**
 * Turn what someone typed into a server address the app can use, or explain
 * why not. Accepts "100.64.1.2:3001", "zion.tail1234.ts.net", full URLs.
 * @returns {{ url: string } | { error: string }}
 */
export function normaliseServerAddress(input) {
  let text = String(input || "").trim();
  if (!text) return { error: "Enter your server's address." };
  if (!/^https?:\/\//i.test(text)) {
    // A Tailscale HTTPS name is the one case where https is the safe guess;
    // everything else on a home network is plain http.
    text = (/\.ts\.net(?::\d+)?(?:\/|$)/i.test(text) ? "https://" : "http://") + text;
  }
  let url;
  try { url = new URL(text); } catch { return { error: "That doesn't look like an address. Try something like 100.101.102.103:3001" }; }
  if (!url.hostname) return { error: "That doesn't look like an address." };
  // The app talks to the server's root; a path someone pasted from the browser
  // (e.g. ".../#/dashboard") is dropped.
  return { url: `${url.protocol}//${url.host}` };
}

function makeResponse(status, body) {
  const text = JSON.stringify(body ?? {});
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => JSON.parse(text),
    text: async () => text,
  };
}

function requestPath(input) {
  if (typeof input === "string") return input;
  if (input && typeof input.url === "string") return input.url;
  return String(input);
}

/**
 * Wrap window.fetch so /api requests go where the connection says.
 * @param {{ mode: "phone", localApi: Function } | { mode: "server", url: string }} target
 * @returns {() => void} undo
 */
export function installFetchRouting(target, win = window) {
  const original = win.fetch.bind(win);
  win.fetch = (input, init) => {
    const path = requestPath(input);
    if (!path.startsWith("/api/")) return original(input, init);
    if (target.mode === "server") return original(target.url + path, init);
    return target.localApi(path, init).then(({ status, body }) => makeResponse(status, body));
  };
  return () => { win.fetch = original; };
}

/**
 * Ask a server whether it is a BYB! server, before saving its address.
 * @returns {Promise<{ ok: true, version: string } | { ok: false, error: string }>}
 */
export async function checkServer(url, fetchImpl = fetch, timeoutMs = 8000) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(`${url}/api/health`, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return { ok: false, error: `The server answered, but not like BYB! (error ${res.status}). Check the port number.` };
    const body = await res.json().catch(() => null);
    if (!body || body.ok !== true) return { ok: false, error: "Something answered at that address, but it isn't BYB!. Check the port number." };
    return { ok: true, version: String(body.version || "unknown") };
  } catch {
    return {
      ok: false,
      error: "Couldn't reach that address. If you're away from home, check Tailscale is switched on in the Tailscale app, then try again.",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
