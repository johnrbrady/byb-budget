// ─────────────────────────────────────────────────────────────────────────────
// Whole-budget backup files for the phone app, and moving a phone budget onto
// a BYB! server.
// ─────────────────────────────────────────────────────────────────────────────

import { isNativeApp } from "./deviceStore.js";

export const BACKUP_FORMAT = "byb-budget-backup";
const BACKUP_VERSION = 1;
const COLLECTIONS = ["transactions", "categories", "recurring", "assets", "transfers", "reconcileLog", "budgetHistory"];
// Lists whose records say which person did something, and the fields that say it.
const CREDITED = ["transactions", "recurring", "transfers", "reconcileLog", "adjustments", "openingBalances"];
const WHO_FIELDS = ["addedBy", "userId", "undoneBy"];

export function makeBackup(doc, { appVersion = "app", now = new Date() } = {}) {
  const { dataVersion: _ignored, ...budget } = doc;
  return { format: BACKUP_FORMAT, formatVersion: BACKUP_VERSION, appVersion, savedAt: now.toISOString(), budget };
}

export function backupFileName(now = new Date()) {
  return `BYB-backup-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Read a backup file's text. Never throws: says what is wrong instead.
 * @returns {{ ok: true, budget: object, savedAt: string|null } | { ok: false, error: string }}
 */
export function readBackup(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { ok: false, error: "That file isn't a BYB! backup (it isn't readable)." }; }
  if (!parsed || parsed.format !== BACKUP_FORMAT || typeof parsed.budget !== "object" || parsed.budget === null) {
    return { ok: false, error: "That file isn't a BYB! backup." };
  }
  if (parsed.formatVersion > BACKUP_VERSION) {
    return { ok: false, error: "This backup was made by a newer version of BYB!. Update the app, then try again." };
  }
  const budget = parsed.budget;
  if (budget.moneyScale !== 100) return { ok: false, error: "This backup's amounts are in an unknown format." };
  for (const key of COLLECTIONS) {
    if (budget[key] !== undefined && !Array.isArray(budget[key])) return { ok: false, error: "This backup is damaged." };
  }
  if (!Array.isArray(budget.users) || budget.users.length === 0) return { ok: false, error: "This backup is damaged (it has no people)." };
  return { ok: true, budget, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null };
}

/**
 * Hand a backup to the person: the iPhone share sheet, or a download in a browser.
 * @returns {Promise<"shared" | "cancelled" | "downloaded">} "cancelled" when the
 *   person closed the share sheet without choosing anywhere to keep it.
 */
export async function shareBackup(backup, fileName = backupFileName()) {
  const text = JSON.stringify(backup, null, 2);
  if (isNativeApp()) {
    const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const { uri } = await Filesystem.writeFile({ path: fileName, directory: Directory.Cache, data: text, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: "BYB! backup", files: [uri] });
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (/cancel/i.test(String(error?.message || error))) return "cancelled";
      throw error;
    }
    return "shared";
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

/**
 * Put a phone budget onto a BYB! server the person has just signed in to.
 * The server keeps its own people and sign-ins; everything a person entered
 * as "me" on the phone is credited to the account they signed in with.
 *
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function moveBudgetToServer({ budget, serverUrl, token, userId, fetchImpl = fetch }) {
  const auth = { Authorization: `Bearer ${token}`, "X-BYB-Money-Scale": "100" };
  const fromId = budget.users?.[0]?.id;
  // Who did something is kept as addedBy, userId or undoneBy depending on the
  // record; every one that names the phone's person moves to the server account.
  const credit = (record) => {
    if (!record || typeof record !== "object") return record;
    const out = { ...record };
    for (const field of WHO_FIELDS) if (out[field] === fromId) out[field] = userId;
    return out;
  };
  const creditAll = (list) => (Array.isArray(list) ? list.map(credit) : list);

  const current = await fetchImpl(`${serverUrl}/api/data`, { headers: auth });
  if (current.status === 401 || current.status === 403) return { ok: false, error: "Sign in to the server again, then try once more." };
  if (!current.ok) return { ok: false, error: `The server couldn't load its budget (error ${current.status}).` };
  const serverBudget = await current.json();
  const { dataVersion } = serverBudget;
  // Replacing a whole household's budget is the owner's or an admin's call.
  const role = (serverBudget.users || []).find((u) => u.id === userId)?.role;
  if (role !== "owner" && role !== "admin") return { ok: false, error: "Only the server's owner or an admin can do this. Sign in as one of them." };

  const { users: _users, settings, dataVersion: _v, ...rest } = budget;
  const payload = {
    ...rest,
    ...Object.fromEntries(CREDITED.filter((key) => rest[key] !== undefined).map((key) => [key, creditAll(rest[key])])),
    dataVersion,
  };
  const saved = await fetchImpl(`${serverUrl}/api/data`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (saved.status === 403) return { ok: false, error: "Only the server's owner or an admin can do this." };
  if (saved.status === 409) return { ok: false, error: "Someone changed the server's budget just now. Try again." };
  if (!saved.ok) {
    const body = await saved.json().catch(() => ({}));
    return { ok: false, error: body.error ? `The server refused the budget: ${body.error}` : `The server refused the budget (error ${saved.status}).` };
  }

  if (settings) {
    await fetchImpl(`${serverUrl}/api/admin/settings`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ currency: settings.currency, locale: settings.locale, timeZone: settings.timeZone }),
    }).catch(() => {});
  }
  return { ok: true };
}
