// ─────────────────────────────────────────────────────────────────────────────
// "Just this phone" mode: answers the app's /api requests from a budget kept on
// the device, so the same screens run with no server at all.
//
// It mirrors server.js where the screens depend on it: the save counter
// (dataVersion) moves on every budget save and every settings change, and a
// stale save gets 409. Users and settings stay the device's own and are not
// overwritten by a budget save, as on the server. There is one person and no
// passwords: anything that only makes sense with several people or sign-ins
// answers 400 with a plain explanation.
// ─────────────────────────────────────────────────────────────────────────────

import { CURRENCIES, DEFAULT_SETTINGS } from "../lib/utils.js";

export const LOCAL_USER_ID = "u-user1";
export const LOCAL_TOKEN = "this-phone";
const MONEY_SCALE = 100;
const NOT_ON_PHONE = "Not available while BYB! keeps your budget on this phone.";

// The budget a brand-new phone household starts with. Categories are left
// empty on purpose: the app adds its default envelopes on first load, exactly
// as it does for a new server household.
export function newPhoneBudget({ name, currency, timeZone } = {}) {
  const chosen = CURRENCIES.find((c) => c.code === currency);
  return {
    transactions: [],
    categories: [],
    recurring: [],
    users: [{ id: LOCAL_USER_ID, name: (name || "").trim() || "Me", role: "owner", colour: "#7FB069" }],
    assets: [],
    transfers: [],
    reconcileLog: [],
    budgetHistory: [],
    unallocatedBalance: 0,
    moneyScale: MONEY_SCALE,
    dataVersion: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(chosen ? { currency: chosen.code, locale: chosen.locale } : {}),
      ...(timeZone ? { timeZone } : {}),
    },
  };
}

function withDefaults(doc) {
  const out = { ...doc };
  if (typeof out.dataVersion !== "number") out.dataVersion = 0;
  if (!Array.isArray(out.reconcileLog)) out.reconcileLog = [];
  if (!Array.isArray(out.budgetHistory)) out.budgetHistory = [];
  out.settings = { ...DEFAULT_SETTINGS, ...(out.settings || {}) };
  out.moneyScale = MONEY_SCALE;
  return out;
}

function parseBody(init) {
  if (!init || init.body == null) return {};
  if (typeof init.body !== "string") return null;
  try { return JSON.parse(init.body); } catch { return null; }
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * @param {{ load: () => Promise<object|null>, save: (doc: object) => Promise<void> }} store
 * @param {{ version?: string }} [options]
 * @returns {(path: string, init?: object) => Promise<{ status: number, body: object }>}
 */
export function createLocalApi(store, { version = "app" } = {}) {
  // One request at a time, so two saves can never interleave their reads and
  // writes of the same document.
  let queue = Promise.resolve();
  const serial = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  async function current() {
    const doc = await store.load();
    if (!doc) throw Object.assign(new Error("No budget on this phone yet"), { status: 404 });
    return withDefaults(doc);
  }

  async function handle(path, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    const route = String(path).split("?")[0];
    const body = parseBody(init);
    if (body === null) return { status: 400, body: { error: "Invalid request" } };

    if (route === "/api/health" && method === "GET") return { status: 200, body: { ok: true, version } };

    const doc = await current();

    if (route === "/api/data" && method === "GET") return { status: 200, body: doc };

    if (route === "/api/data/version" && method === "GET") return { status: 200, body: { dataVersion: doc.dataVersion } };

    if (route === "/api/data" && method === "POST") {
      if (!isPlainObject(body)) return { status: 400, body: { error: "Invalid budget" } };
      const clientVersion = typeof body.dataVersion === "number" ? body.dataVersion : 0;
      if (clientVersion !== doc.dataVersion) {
        return { status: 409, body: { error: "Your budget changed since it was loaded", dataVersion: doc.dataVersion } };
      }
      const next = { ...body, users: doc.users, settings: doc.settings, moneyScale: MONEY_SCALE, dataVersion: doc.dataVersion + 1 };
      await store.save(next);
      return { status: 200, body: { ok: true, dataVersion: next.dataVersion } };
    }

    if (route === "/api/users" && method === "GET") {
      return { status: 200, body: { users: (doc.users || []).map((u) => ({ id: u.id, name: u.name, colour: u.colour })) } };
    }

    if (route === "/api/setup-status" && method === "GET") return { status: 200, body: { needsSetup: false, owner: null } };

    if (route === "/api/auth/welcome-seen" && method === "POST") {
      await store.save({ ...doc, users: doc.users.map((u) => (u.id === LOCAL_USER_ID ? { ...u, hasSeenWelcome: true } : u)) });
      return { status: 200, body: { ok: true } };
    }

    if (route === "/api/auth/update-profile" && method === "POST") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name || name.length > 50) return { status: 400, body: { error: "Name required (max 50 chars)" } };
      await store.save({ ...doc, users: doc.users.map((u) => (u.id === LOCAL_USER_ID ? { ...u, name } : u)) });
      return { status: 200, body: { ok: true, name } };
    }

    if (route === "/api/admin/settings" && method === "POST") {
      const next = { ...doc.settings };
      if (body.currency !== undefined) {
        const chosen = CURRENCIES.find((c) => c.code === body.currency);
        if (!chosen) return { status: 400, body: { error: "Unsupported currency" } };
        next.currency = chosen.code;
        next.locale = typeof body.locale === "string" ? body.locale : chosen.locale;
      }
      if (body.timeZone !== undefined) {
        if (typeof body.timeZone !== "string" || !body.timeZone) return { status: 400, body: { error: "Invalid time zone" } };
        next.timeZone = body.timeZone;
      }
      const saved = { ...doc, settings: next, dataVersion: doc.dataVersion + 1 };
      await store.save(saved);
      return { status: 200, body: { ok: true, settings: next, dataVersion: saved.dataVersion } };
    }

    if (route === "/api/admin/notices" && method === "GET") return { status: 200, body: { apiKeyShort: false, recommendedApiKeyLength: 24 } };
    if (route === "/api/events/reconcile" && method === "POST") return { status: 200, body: { ok: true, webhook: false } };
    if (route === "/api/auth/logout" && method === "POST") return { status: 200, body: { ok: true } };

    return { status: 400, body: { error: NOT_ON_PHONE } };
  }

  return (path, init) => serial(async () => {
    try {
      return await handle(path, init);
    } catch (e) {
      return { status: e.status || 500, body: { error: e.status ? e.message : "Could not read the budget on this phone" } };
    }
  });
}
