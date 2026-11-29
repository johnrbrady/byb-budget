import fs from "fs";
import os from "os";
import path from "path";
import net from "net";
import http from "http";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { spawn, spawnSync } from "child_process";
import packageJson from "../package.json";

// Server-side tests for the November 2026 review (F-01 to F-29). Each test
// starts a real server on a free port against a throwaway data folder.
jest.setTimeout(120_000);

// jest.setup.js fixes Date at June 2026 for the client suites. These tests
// compare times with a real server process, so they need the real clock.
beforeEach(() => jest.useRealTimers());

const OWNER_ID = "u-owner";
const MEMBER_ID = "u-member";
const OWNER_PASSWORD = "owner-pass";
const MEMBER_PASSWORD = "member-pass";
const API_KEY = "synthetic-integration-key-long-enough";
const MONEY = { "X-BYB-Money-Scale": "100" };
const TEMPORARY_PASSWORD = /^[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}$/;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function rawRequest(port, method, route, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      path: route,
      method,
      headers: {
        ...(payload !== null ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => {
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
        resolve({ status: res.statusCode, body: parsed, headers: res.headers });
      });
    });
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function request(port, method, route, body, token, extraHeaders = {}) {
  return rawRequest(port, method, route, body === undefined ? null : JSON.stringify(body), {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  });
}

function budget(overrides = {}) {
  return {
    transactions: [],
    categories: [],
    recurring: [],
    users: [
      { id: OWNER_ID, name: "Synthetic Owner", role: "owner", colour: "#7FB069" },
      { id: MEMBER_ID, name: "Synthetic Member", role: "member", colour: "#5F8A4F" },
    ],
    assets: [],
    transfers: [],
    reconcileLog: [],
    budgetHistory: [],
    unallocatedBalance: 0,
    moneyScale: 100,
    dataVersion: 0,
    ...overrides,
  };
}

const pristineBudget = () => budget({ users: [{ id: OWNER_ID, name: "User 1", role: "owner", colour: "#7FB069" }] });

function passwordStore() {
  return {
    [OWNER_ID]: bcrypt.hashSync(OWNER_PASSWORD, 4),
    [MEMBER_ID]: bcrypt.hashSync(MEMBER_PASSWORD, 4),
  };
}

function spawnServer(dataDir, port, env) {
  return spawn(process.execPath, [path.resolve("server.js")], {
    cwd: path.resolve("."),
    env: { ...process.env, BYB_DATA_DIR: dataDir, BYB_PORT: String(port), BYB_BCRYPT_ROUNDS: "4", BYB_API_KEY: API_KEY, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
}

async function startServer({ budgetData = budget(), passwords = passwordStore(), sessions = {}, env = {}, rawBudget = null } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "byb-hardening-"));
  fs.writeFileSync(path.join(dataDir, "budget.json"), rawBudget ?? JSON.stringify(budgetData, null, 2));
  fs.writeFileSync(path.join(dataDir, "passwords.json"), JSON.stringify(passwords, null, 2));
  fs.writeFileSync(path.join(dataDir, "sessions.json"), JSON.stringify(sessions, null, 2));
  const port = await freePort();
  let output = "";
  const child = spawnServer(dataDir, port, env);
  child.stdout.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Server did not start. Output: ${output}`)), 15_000);
    const check = () => {
      if (output.includes("BYB! server running")) {
        clearTimeout(timeout);
        child.stdout.off("data", check);
        resolve();
      }
    };
    child.stdout.on("data", check);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited early with ${code}. Output: ${output}`));
    });
  });
  return {
    child,
    dataDir,
    port,
    output: () => output,
    file: (name) => path.join(dataDir, name),
    read: (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8")),
    stop() {
      child.kill();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

async function withServer(options, run) {
  const server = await startServer(options);
  try {
    await run(server);
  } finally {
    server.stop();
  }
}

const login = (server, userId, password) => request(server.port, "POST", "/api/auth/login", { userId, password });
async function token(server, userId = OWNER_ID, password = OWNER_PASSWORD) {
  const response = await login(server, userId, password);
  expect(response.status).toBe(200);
  return response.body.token;
}
const load = (server, auth) => request(server.port, "GET", "/api/data", undefined, auth, MONEY);
const save = (server, auth, document) => request(server.port, "POST", "/api/data", document, auth, MONEY);

// A document carrying every shape the current client writes: a split income,
// a fill-mode income, an imported row, a form-saved expense with its
// scaffolding fields, envelopes with targets, a recurring rule, a transfer, a
// fill record, an asset, a reconcile that drew on Unallocated and was undone,
// each kind of adjustment, and a budget-history month.
function fullClientDocument(base) {
  return {
    ...base,
    unallocatedBalance: -2500,
    categories: [
      { id: "c-salary", name: "Salary", type: "income", colour: "#7FB069", monthlyBudget: null },
      { id: "c-food", name: "Groceries", type: "expense", colour: "#7FB069", baseAmount: 50000, monthlyBudget: 50000, envelopeBalance: 12345, isAccumulating: false, suggestedPct: 10, targetAmount: 0, targetDate: "" },
      { id: "c-save", name: "Savings", type: "expense", colour: "#7fb069", baseAmount: 10000, envelopeBalance: 0, isAccumulating: true, protected: true, suggestedPct: 0.5, sortOrder: 3, targetAmount: 90000, targetDate: "2027-03-31" },
    ],
    transactions: [
      { id: "t1", date: "2026-11-01", amount: 100000, type: "income", categoryId: "c-salary", description: "Pay", isRecurring: false, recurringId: null, allocations: [{ catId: "c-food", amount: 40000 }], addedBy: OWNER_ID, createdAt: "2026-11-01T00:00:00.000Z" },
      { id: "t2", date: "2026-11-02", amount: 2550, type: "expense", categoryId: "c-food", description: "Shop", addedBy: OWNER_ID, fromCatId: "", toCatId: "", allocatedEnvelopeId: "", isRecurring: false, recurringId: null, createdAt: "2026-11-02T00:00:00.000Z", allocations: [] },
      { id: "t3", date: "2026-11-03", amount: 999, type: "expense", categoryId: "c-food", description: "Imported", isRecurring: false, recurringId: null, allocations: [], imported: true, addedBy: OWNER_ID, createdAt: "2026-11-03T00:00:00.000Z" },
      { id: "t4", date: "2026-11-04", amount: 5000, type: "expense", categoryId: "c-food", description: "Bill", isRecurring: true, recurringId: "r1", allocations: [], createdAt: "2026-11-04T00:00:00.000Z" },
    ],
    recurring: [
      { id: "r1", label: "Rent", amount: 5000, type: "expense", categoryId: "c-food", frequency: "monthly", nextDueDate: "2026-12-04", dueDay: 4, addedBy: OWNER_ID },
      { id: "r2", label: "Gym", amount: 2000, type: "expense", categoryId: "c-food", frequency: "fortnightly", nextDueDate: "2026-11-20", startDate: "2026-01-01" },
    ],
    transfers: [
      { id: "x1", date: "2026-11-05", fromId: "c-food", toId: "c-save", amount: 1000, description: "", createdAt: "2026-11-05T00:00:00.000Z" },
      { id: "x2", date: "2026-11-05", fromId: "unallocated", toId: "c-food", amount: 2000, userId: OWNER_ID, kind: "fill" },
      { id: "x3", date: "2026-11-05", fromId: "unallocated", toId: "c-save", amount: 3000, userId: OWNER_ID, kind: "fill", description: "Fill All" },
    ],
    assets: [{ id: "a1", name: "House", value: 50000000 }, { id: "a2", name: "Loan", value: -20000000 }],
    reconcileLog: [
      { id: "rc2", date: "2026-11-06", at: "2026-11-06T00:00:00.000Z", userId: OWNER_ID, pooled: 0, toppedUp: 1, returned: 0, fromUnallocated: 500, unallocatedBefore: -2000, movements: [{ catId: "c-food", before: -500, amount: 500, after: 0 }], undoneAt: "2026-11-06T01:00:00.000Z", undoneBy: OWNER_ID },
      { id: "rc1", date: "2026-10-31", at: "2026-10-31T00:00:00.000Z", userId: OWNER_ID, pooled: 1000, toppedUp: 0, returned: 1000, movements: [{ catId: "c-food", before: 1000, amount: -1000, after: 0 }] },
    ],
    adjustments: [
      { id: "ad1", date: "2026-11-01", at: "2026-11-01T00:00:00.000Z", userId: OWNER_ID, kind: "opening", before: 0, after: 1000, amount: 1000, entries: [{ catId: "c-food", before: 0, amount: 1000, after: 1000 }] },
      { id: "ad2", date: "2026-11-01", at: "2026-11-01T00:00:00.000Z", userId: OWNER_ID, kind: "reset", before: 1000, after: 0, amount: -1000, unallocated: { before: 0, after: 0 }, entries: [] },
      { id: "ad3", date: "2026-11-01", at: "2026-11-01T00:00:00.000Z", userId: OWNER_ID, kind: "set-unallocated", before: 0, after: 500, amount: 500, unallocated: { before: 0, after: 500 }, entries: [] },
    ],
    budgetHistory: [{ month: "2026-11", categories: [{ categoryId: "c-food", categoryName: "Groceries", baseAmount: 50000, targetAmount: 0, targetDate: "" }] }],
    settings: { currency: "AUD", locale: "en-AU", timeZone: "Australia/Melbourne" },
  };
}

// ── F-01 ───────────────────────────────────────────────────────────────────
test("F-01: a cents file with an over-allocated income still starts and serves health", async () => {
  const overAllocated = budget({
    transactions: [{ id: "t1", date: "2026-11-01", type: "income", amount: 10000, categoryId: "c-salary", allocations: [{ catId: "c-food", amount: 15000 }] }],
    categories: [{ id: "c-food", name: "Food", type: "expense", envelopeBalance: 15000 }],
    unallocatedBalance: -5000,
    mystery: 7,
  });
  await withServer({ budgetData: overAllocated }, async (server) => {
    const health = await request(server.port, "GET", "/api/health");
    expect(health.status).toBe(200);
    expect(server.output()).toContain("allocationsWithinIncome");
    expect(server.output()).toContain("unexpected numeric paths: mystery");
    const auth = await token(server);
    expect((await load(server, auth)).status).toBe(200);
  });
});

// ── F-02 ───────────────────────────────────────────────────────────────────
test("F-02: every shape the client saves is accepted, including fills and undone reconciles", async () => {
  await withServer({}, async (server) => {
    const auth = await token(server);
    const loaded = await load(server, auth);
    const response = await save(server, auth, fullClientDocument(loaded.body));
    expect(response).toMatchObject({ status: 200, body: { dataVersion: 1 } });
    const stored = server.read("budget.json");
    expect(stored.transfers[1]).toMatchObject({ fromId: "unallocated", kind: "fill" });
    expect(stored.reconcileLog[0]).toMatchObject({ fromUnallocated: 500, unallocatedBefore: -2000, undoneBy: OWNER_ID });
  });
});

test("F-02: the reviewer's malformed transaction and other bad records are refused and the file is unchanged", async () => {
  await withServer({}, async (server) => {
    const auth = await token(server);
    const loaded = (await load(server, auth)).body;
    const before = fs.readFileSync(server.file("budget.json"));
    const good = { id: "t1", date: "2026-11-01", type: "expense", amount: 100, categoryId: "c-food", description: "ok" };
    const cases = [
      [{ ...good, description: 12345 }, "transactions[0].description"],
      [{ ...good, categoryId: { nested: true } }, "transactions[0].categoryId"],
      [{ ...good, date: "not-a-date" }, "transactions[0].date"],
      [{ ...good, date: "2026-02-30" }, "transactions[0].date"],
      [{ ...good, surprise: "x" }, "transactions[0].surprise is not a known field"],
      [{ ...good, id: "x".repeat(101) }, "transactions[0].id"],
      [{ ...good, description: "x".repeat(501) }, "transactions[0].description"],
      [{ ...good, type: "income", allocations: [{ catId: "c-food", amount: 0 }] }, "allocations[0].amount"],
    ];
    for (const [transaction, message] of cases) {
      const response = await save(server, auth, { ...loaded, transactions: [transaction] });
      expect(response.status).toBe(400);
      expect(response.body.error).toContain(message);
    }
    const otherCases = [
      [{ categories: [{ id: "c1", name: "Food", type: "expense", colour: "green" }] }, "colour"],
      [{ recurring: [{ id: "r1", amount: 100, type: "expense", frequency: "yearly", nextDueDate: "2026-11-01" }] }, "frequency"],
      [{ transfers: [{ id: "x1", date: "2026-11-01", fromId: "c-a", toId: "c-b", amount: 100, kind: "fill" }] }, "fromId"],
      [{ transfers: [{ id: "x1", date: "2026-11-01", fromId: "unallocated", toId: "c-b", amount: 100 }] }, "kind"],
      [{ reconcileLog: [{ id: "rc", date: "2026-11-01", fromUnallocated: -1 }] }, "fromUnallocated"],
      [{ adjustments: [{ id: "ad", date: "2026-11-01", kind: "undo-reconcile", amount: 0 }] }, "kind"],
      [{ settings: { currency: "XYZ" } }, "currency"],
      [{ mysteryCount: 2 }, "Unknown field"],
      [{ assets: [{ id: "a1", name: "House", value: 1, rate: 3 }] }, "rate"],
    ];
    for (const [patch, message] of otherCases) {
      const response = await save(server, auth, { ...loaded, ...patch });
      expect(response.status).toBe(400);
      expect(response.body.error).toContain(message);
    }
    expect(fs.readFileSync(server.file("budget.json"))).toEqual(before);
  });
});

test("F-02: every collection is capped", async () => {
  await withServer({}, async (server) => {
    const auth = await token(server);
    const loaded = (await load(server, auth)).body;
    const rule = (index) => ({ id: `r${index}`, amount: 100, type: "expense", frequency: "monthly", nextDueDate: "2026-11-01" });
    const response = await save(server, auth, { ...loaded, recurring: Array.from({ length: 1001 }, (_, index) => rule(index)) });
    expect(response.status).toBe(400);
    expect(response.body.error).toContain("Too many recurring rules (max 1,000)");
    const logs = await save(server, auth, { ...loaded, reconcileLog: Array.from({ length: 121 }, (_, index) => ({ id: `rc${index}`, date: "2026-11-01" })) });
    expect(logs.body.error).toContain("Too many reconcile entries");
  });
});

test("F-02: a record already stored before the schema existed does not block the next save", async () => {
  const legacyRecord = { id: "old", date: "", type: "expense", amount: 100, categoryId: "c-food", note: "from an old build" };
  await withServer({ budgetData: budget({ transactions: [legacyRecord] }) }, async (server) => {
    const auth = await token(server);
    const loaded = (await load(server, auth)).body;
    const unchanged = await save(server, auth, { ...loaded, unallocatedBalance: 5 });
    expect(unchanged.status).toBe(200);
    const edited = await save(server, auth, { ...loaded, dataVersion: 1, transactions: [{ ...legacyRecord, amount: 200 }] });
    expect(edited.status).toBe(400);
  });
});

// ── F-03 ───────────────────────────────────────────────────────────────────
test("F-03: 12,000 transactions save, 60,000 are refused by count, an oversized body is 413 and bad JSON is 400", async () => {
  await withServer({}, async (server) => {
    const auth = await token(server);
    const loaded = (await load(server, auth)).body;
    const tx = (index) => ({ id: `tx-${index}`, date: "2026-11-01", amount: 1234, type: "expense", categoryId: "c-food", description: `Synthetic transaction ${index}`, isRecurring: false, recurringId: null, allocations: [], addedBy: OWNER_ID, createdAt: "2026-11-01T00:00:00.000Z" });
    const big = await save(server, auth, { ...loaded, transactions: Array.from({ length: 12_000 }, (_, index) => tx(index)) });
    expect(big).toMatchObject({ status: 200, body: { dataVersion: 1 } });

    const tooMany = await save(server, auth, { ...loaded, dataVersion: 1, transactions: Array.from({ length: 60_000 }, (_, index) => ({ id: `t${index}`, date: "2026-11-01", amount: 1, type: "expense" })) });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain("Too many transactions");

    const oversized = await rawRequest(server.port, "POST", "/api/data", JSON.stringify({ ...loaded, padding: "x".repeat(21 * 1024 * 1024) }), { Authorization: `Bearer ${auth}`, ...MONEY });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error).toContain("too large");

    const malformed = await rawRequest(server.port, "POST", "/api/data", "{not json", { Authorization: `Bearer ${auth}`, ...MONEY });
    expect(malformed).toMatchObject({ status: 400, body: { error: "Request body is not valid JSON" } });

    const smallRoute = await rawRequest(server.port, "POST", "/api/auth/login", JSON.stringify({ userId: OWNER_ID, password: "x".repeat(200 * 1024) }));
    expect(smallRoute.status).toBe(413);
  });
});

test("F-03: a user removed from the file by another process loses access (the user cache follows the file)", async () => {
  await withServer({}, async (server) => {
    const member = await token(server, MEMBER_ID, MEMBER_PASSWORD);
    expect((await request(server.port, "GET", "/api/data/version", undefined, member)).status).toBe(200);
    const data = server.read("budget.json");
    data.users = data.users.filter((user) => user.id !== MEMBER_ID);
    fs.writeFileSync(server.file("budget.json"), JSON.stringify(data, null, 2));
    expect((await request(server.port, "GET", "/api/data/version", undefined, member)).status).toBe(401);
  });
});

// ── F-04 ───────────────────────────────────────────────────────────────────
test("F-04: /api/data/version reports the stored version to signed-in users only", async () => {
  await withServer({}, async (server) => {
    expect((await request(server.port, "GET", "/api/data/version")).status).toBe(401);
    const auth = await token(server);
    expect(await request(server.port, "GET", "/api/data/version", undefined, auth)).toMatchObject({ status: 200, body: { dataVersion: 0 } });
    const loaded = (await load(server, auth)).body;
    await save(server, auth, { ...loaded, unallocatedBalance: 100 });
    expect((await request(server.port, "GET", "/api/data/version", undefined, auth)).body).toEqual({ dataVersion: 1 });
  });
});

// ── F-05 ───────────────────────────────────────────────────────────────────
test("F-05: a session used past half its 30-day life is extended; a fresh one is not rewritten", async () => {
  const now = Date.now();
  const day = 24 * 3600_000;
  const sessions = {
    [sha256("old-token")]: { userId: MEMBER_ID, createdAt: now - 20 * day, expiresAt: now + 2 * day, hashed: true },
    [sha256("new-token")]: { userId: OWNER_ID, createdAt: now - 60_000, expiresAt: now + 30 * day - 60_000, hashed: true },
  };
  await withServer({ sessions }, async (server) => {
    expect((await request(server.port, "GET", "/api/data/version", undefined, "old-token")).status).toBe(200);
    expect((await request(server.port, "GET", "/api/data/version", undefined, "new-token")).status).toBe(200);
    const stored = server.read("sessions.json");
    expect(stored[sha256("old-token")].expiresAt).toBeGreaterThan(now + 29 * day);
    expect(stored[sha256("new-token")].expiresAt).toBe(sessions[sha256("new-token")].expiresAt);
    expect(stored[sha256("new-token")].renewedAt).toBeUndefined();
  });
});

test("F-05: a new login lasts 30 days by default and BYB_SESSION_TTL_HOURS still applies", async () => {
  await withServer({}, async (server) => {
    const before = Date.now();
    const auth = await token(server);
    const session = server.read("sessions.json")[sha256(auth)];
    expect(session.expiresAt - before).toBeGreaterThan(29.9 * 24 * 3600_000);
  });
  await withServer({ env: { BYB_SESSION_TTL_HOURS: "2" } }, async (server) => {
    const before = Date.now();
    const auth = await token(server);
    const session = server.read("sessions.json")[sha256(auth)];
    expect(session.expiresAt - before).toBeLessThanOrEqual(2 * 3600_000 + 5_000);
  });
});

// ── F-06 / F-07 ────────────────────────────────────────────────────────────
test("F-06/F-07: settings default, change only through the admin route, and reach the summary", async () => {
  await withServer({}, async (server) => {
    const owner = await token(server);
    const member = await token(server, MEMBER_ID, MEMBER_PASSWORD);
    const loaded = (await load(server, owner)).body;
    expect(loaded.settings).toEqual({ currency: "AUD", locale: "en-AU", timeZone: "Australia/Melbourne" });

    // A normal save cannot change settings, even when it sends valid ones.
    const sneaky = await save(server, member, { ...loaded, settings: { currency: "USD", locale: "en-US", timeZone: "America/New_York" } });
    expect(sneaky.status).toBe(200);
    expect(server.read("budget.json")).not.toHaveProperty("settings");

    expect((await request(server.port, "POST", "/api/admin/settings", { currency: "USD" }, member)).status).toBe(403);
    expect((await request(server.port, "POST", "/api/admin/settings", { currency: "TTD" }, owner)).status).toBe(400);
    expect((await request(server.port, "POST", "/api/admin/settings", { locale: "en_AU" }, owner)).status).toBe(400);
    expect((await request(server.port, "POST", "/api/admin/settings", { timeZone: "Mars/Base" }, owner)).status).toBe(400);
    expect((await request(server.port, "POST", "/api/admin/settings", { colour: "red" }, owner)).status).toBe(400);
    expect((await request(server.port, "POST", "/api/admin/settings", {}, owner)).status).toBe(400);

    const changed = await request(server.port, "POST", "/api/admin/settings", { currency: "JPY", timeZone: "america/port_of_spain" }, owner);
    expect(changed).toMatchObject({
      status: 200,
      body: { ok: true, settings: { currency: "JPY", locale: "en-AU", timeZone: "America/Port_of_Spain" }, dataVersion: 2 },
    });
    // The member's next save is stale and must reload, like any other change.
    const stale = await save(server, member, { ...loaded, dataVersion: 1 });
    expect(stale.status).toBe(409);

    // Saves keep the stored settings.
    const reloaded = (await load(server, member)).body;
    expect((await save(server, member, { ...reloaded, settings: { currency: "AUD" } })).status).toBe(200);
    expect(server.read("budget.json").settings.currency).toBe("JPY");

    const summary = await request(server.port, "GET", "/api/integrations/summary", undefined, undefined, { "X-API-Key": API_KEY });
    expect(summary.body.currency).toBe("JPY");
  });
});

// ── F-08 ───────────────────────────────────────────────────────────────────
test("F-08: health reports the package version and nothing about the household", async () => {
  await withServer({}, async (server) => {
    const health = await request(server.port, "GET", "/api/health");
    expect(health.body).toEqual({ ok: true, version: packageJson.version });
  });
});

// ── F-09 ───────────────────────────────────────────────────────────────────
test("F-09: a pristine install is set up through setup, not by the first login", async () => {
  await withServer({ budgetData: pristineBudget(), passwords: {} }, async (server) => {
    expect((await request(server.port, "GET", "/api/setup-status")).body).toEqual({ needsSetup: true, owner: { id: OWNER_ID, name: "User 1" } });
    const firstLogin = await login(server, OWNER_ID, "chosen-password");
    expect(firstLogin).toMatchObject({ status: 409, body: { needsSetup: true } });
    expect(server.read("passwords.json")).toEqual({});

    expect((await request(server.port, "POST", "/api/auth/setup", { userId: "u-someone-else", password: "chosen-password" })).status).toBe(400);
    expect((await request(server.port, "POST", "/api/auth/setup", { userId: OWNER_ID, password: "chosen-password", currency: "TTD" })).status).toBe(400);
    expect((await request(server.port, "POST", "/api/auth/setup", { userId: OWNER_ID, password: "é".repeat(37) })).body.error).toContain("72 bytes");

    const setup = await request(server.port, "POST", "/api/auth/setup", {
      userId: OWNER_ID, password: "chosen-password", name: "Pat", currency: "USD", locale: "en-US", timeZone: "America/Port_of_Spain",
    });
    expect(setup).toMatchObject({ status: 200, body: { userId: OWNER_ID, mustChangePassword: false } });
    expect(typeof setup.body.token).toBe("string");
    const loaded = (await load(server, setup.body.token)).body;
    expect(loaded.users[0].name).toBe("Pat");
    expect(loaded.settings).toEqual({ currency: "USD", locale: "en-US", timeZone: "America/Port_of_Spain" });

    expect((await request(server.port, "GET", "/api/setup-status")).body).toEqual({ needsSetup: false, owner: null });
    const again = await request(server.port, "POST", "/api/auth/setup", { userId: OWNER_ID, password: "attacker-password" });
    expect(again).toMatchObject({ status: 409, body: { needsSetup: false } });
    expect((await login(server, OWNER_ID, "chosen-password")).status).toBe(200);
  });
});

test("F-09: a temporary password must be replaced before anything else works", async () => {
  await withServer({}, async (server) => {
    const owner = await token(server);
    const added = await request(server.port, "POST", "/api/admin/add-user", { name: "New Person" }, owner);
    expect(added.body.temporaryPassword).toMatch(TEMPORARY_PASSWORD);
    const newId = added.body.user.id;

    // Typed on a phone: capitalised, without the dashes.
    const typed = added.body.temporaryPassword.replace(/-/g, "").toUpperCase();
    const first = await login(server, newId, typed);
    expect(first).toMatchObject({ status: 200, body: { userId: newId, mustChangePassword: true } });
    const temporaryToken = first.body.token;

    for (const [method, route] of [["GET", "/api/data"], ["GET", "/api/data/version"], ["POST", "/api/auth/update-profile"], ["POST", "/api/events/reconcile"]]) {
      const response = await request(server.port, method, route, method === "POST" ? { name: "X" } : undefined, temporaryToken);
      expect(response).toMatchObject({ status: 403, body: { mustChangePassword: true } });
    }
    expect((await request(server.port, "GET", "/api/setup-status")).status).toBe(200);

    const changed = await request(server.port, "POST", "/api/auth/set-password", { currentPassword: added.body.temporaryPassword, newPassword: "my own password" }, temporaryToken);
    expect(changed.status).toBe(200);
    expect((await request(server.port, "GET", "/api/data", undefined, temporaryToken)).status).toBe(200);
    expect(typeof server.read("passwords.json")[newId]).toBe("string");
    expect((await login(server, newId, "my own password")).body.mustChangePassword).toBe(false);
  });
});

test("F-09: a must-change account can still sign out", async () => {
  await withServer({}, async (server) => {
    const owner = await token(server);
    const reset = await request(server.port, "POST", "/api/admin/reset-password", { targetUserId: MEMBER_ID }, owner);
    const member = (await login(server, MEMBER_ID, reset.body.temporaryPassword)).body.token;
    expect((await request(server.port, "POST", "/api/auth/logout", undefined, member)).status).toBe(200);
    expect((await request(server.port, "GET", "/api/data/version", undefined, member)).status).toBe(401);
  });
});

test("F-09: an unused temporary password expires after 7 days", async () => {
  const passwords = {
    ...passwordStore(),
    [MEMBER_ID]: { hash: bcrypt.hashSync("abcdefghjkmn", 4), mustChange: true, issuedAt: Date.now() - 8 * 24 * 3600_000 },
  };
  await withServer({ passwords }, async (server) => {
    const response = await login(server, MEMBER_ID, "abcd-efgh-jkmn");
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ temporaryPasswordExpired: true });
    expect(response.body.error).toContain("expired");
    expect(response.body).not.toHaveProperty("token");
  });
});

test("F-09: reset-owner.js clears the owner's password and sessions and prints a temporary one", async () => {
  const server = await startServer();
  try {
    const ownerToken = await token(server);
    server.child.kill();
    await new Promise((resolve) => server.child.once("exit", resolve));

    const result = spawnSync(process.execPath, [path.resolve("reset-owner.js")], {
      cwd: path.resolve("."),
      env: { ...process.env, BYB_DATA_DIR: server.dataDir, BYB_BCRYPT_ROUNDS: "4" },
      encoding: "utf8",
      windowsHide: true,
    });
    expect(result.status).toBe(0);
    const printed = result.stdout.match(/[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}/);
    expect(printed).not.toBeNull();
    expect(result.stdout).toContain("Synthetic Owner");
    const stored = server.read("passwords.json");
    expect(stored[OWNER_ID]).toMatchObject({ mustChange: true });
    expect(typeof stored[MEMBER_ID]).toBe("string");
    expect(Object.values(server.read("sessions.json")).some((session) => session.userId === OWNER_ID)).toBe(false);

    const port = await freePort();
    const child = spawnServer(server.dataDir, port, {});
    let output = "";
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(output)), 15_000);
      child.stdout.on("data", (chunk) => { output += chunk; if (output.includes("BYB! server running")) { clearTimeout(timeout); resolve(); } });
    });
    try {
      expect((await request(port, "GET", "/api/data/version", undefined, ownerToken)).status).toBe(401);
      expect((await request(port, "POST", "/api/auth/login", { userId: OWNER_ID, password: OWNER_PASSWORD })).status).toBe(401);
      const back = await request(port, "POST", "/api/auth/login", { userId: OWNER_ID, password: printed[0] });
      expect(back).toMatchObject({ status: 200, body: { mustChangePassword: true } });
    } finally {
      child.kill();
    }
  } finally {
    server.stop();
  }
});

// ── F-23 ───────────────────────────────────────────────────────────────────
test("F-23: five wrong passwords make that account wait, even for the right one", async () => {
  await withServer({}, async (server) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await login(server, MEMBER_ID, "wrong-password")).status).toBe(401);
    }
    const locked = await login(server, MEMBER_ID, MEMBER_PASSWORD);
    expect(locked.status).toBe(429);
    expect(locked.body.retryAfter).toBeGreaterThan(20);
    expect(locked.body.retryAfter).toBeLessThanOrEqual(30);
    expect(locked.headers["retry-after"]).toBeDefined();
    // Other accounts are unaffected.
    expect((await login(server, OWNER_ID, OWNER_PASSWORD)).status).toBe(200);
  });
});

test("F-23: successful sign-ins do not use up the login limit", async () => {
  await withServer({}, async (server) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      expect((await login(server, OWNER_ID, OWNER_PASSWORD)).status).toBe(200);
    }
  });
});

test("F-23: with BYB_TRUST_PROXY set, each forwarded client has its own login limit", async () => {
  await withServer({ env: { BYB_TRUST_PROXY: "1" } }, async (server) => {
    const attempt = (ip) => request(server.port, "POST", "/api/auth/login", { userId: "u-nobody", password: "wrong-password" }, undefined, { "X-Forwarded-For": ip });
    for (let index = 0; index < 15; index++) await attempt("203.0.113.1");
    expect((await attempt("203.0.113.1")).status).toBe(429);
    expect((await attempt("203.0.113.2")).status).toBe(401);
  });
  await withServer({}, async (server) => {
    // Without it the header is ignored: spoofing it buys nothing.
    const attempt = (ip) => request(server.port, "POST", "/api/auth/login", { userId: "u-nobody", password: "wrong-password" }, undefined, { "X-Forwarded-For": ip });
    for (let index = 0; index < 15; index++) await attempt(`203.0.113.${index}`);
    expect((await attempt("203.0.113.99")).status).toBe(429);
  });
});

// ── F-24 ───────────────────────────────────────────────────────────────────
test("F-24: the script policy no longer allows inline scripts", async () => {
  await withServer({}, async (server) => {
    const policy = (await request(server.port, "GET", "/api/health")).headers["content-security-policy"];
    expect(policy).toMatch(/script-src 'self'(;|$)/);
    expect(policy).toContain("style-src 'self' 'unsafe-inline'");
  });
});

// ── F-25 ───────────────────────────────────────────────────────────────────
test("F-25: concurrent password changes and an admin add-user both land", async () => {
  await withServer({}, async (server) => {
    const owner = await token(server);
    const member = await token(server, MEMBER_ID, MEMBER_PASSWORD);
    const [added, changed] = await Promise.all([
      request(server.port, "POST", "/api/admin/add-user", { name: "Racer" }, owner),
      request(server.port, "POST", "/api/auth/set-password", { currentPassword: MEMBER_PASSWORD, newPassword: "member-new-pass" }, member),
    ]);
    expect(added.status).toBe(200);
    expect(changed.status).toBe(200);
    const stored = server.read("passwords.json");
    expect(stored[added.body.user.id]).toMatchObject({ mustChange: true });
    expect((await login(server, MEMBER_ID, "member-new-pass")).status).toBe(200);
  });
});

// ── F-26 ───────────────────────────────────────────────────────────────────
// DEC-028: a short key is a suggestion to change, never a reason to stop.
test("F-26: a short integrations key still starts, still works, and is flagged to admins only", async () => {
  await withServer({ env: { BYB_API_KEY: "short-key-1" } }, async (server) => {
    expect(server.output()).toContain("BYB_API_KEY is shorter than the recommended 24 characters");
    const summary = await request(server.port, "GET", "/api/integrations/summary", undefined, undefined, { "X-API-Key": "short-key-1" });
    expect(summary.status).toBe(200);

    expect((await request(server.port, "GET", "/api/admin/notices")).status).toBe(401);
    const memberToken = await token(server, MEMBER_ID, MEMBER_PASSWORD);
    expect((await request(server.port, "GET", "/api/admin/notices", undefined, memberToken)).status).toBe(403);
    const health = await request(server.port, "GET", "/api/health");
    expect(JSON.stringify(health.body)).not.toMatch(/apiKey/i);

    const notices = await request(server.port, "GET", "/api/admin/notices", undefined, await token(server));
    expect(notices.status).toBe(200);
    expect(notices.body).toEqual({ apiKeyShort: true, recommendedApiKeyLength: 24 });
  });
});

test("F-26: a long integrations key raises no notice", async () => {
  await withServer({}, async (server) => {
    expect(server.output()).not.toContain("BYB_API_KEY is shorter");
    const notices = await request(server.port, "GET", "/api/admin/notices", undefined, await token(server));
    expect(notices.body.apiKeyShort).toBe(false);
  });
});

test("F-26: wrong integration keys are refused and count toward the login limit", async () => {
  await withServer({}, async (server) => {
    let response;
    for (let attempt = 0; attempt < 16; attempt++) {
      response = await request(server.port, "GET", "/api/integrations/summary", undefined, undefined, { "X-API-Key": "wrong-key-of-a-reasonable-length" });
    }
    expect(response.status).toBe(429);
  });
});

test("F-26: the webhook carries the saved reconcile entry, never the posted body", async () => {
  const received = [];
  const hook = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => { received.push(JSON.parse(body)); res.end("ok"); });
  });
  await new Promise((resolve) => hook.listen(0, "127.0.0.1", resolve));
  const hookUrl = `http://127.0.0.1:${hook.address().port}/hook`;
  try {
    await withServer({ env: { BYB_WEBHOOK_URL: hookUrl } }, async (server) => {
      const member = await token(server, MEMBER_ID, MEMBER_PASSWORD);
      const posted = await request(server.port, "POST", "/api/events/reconcile", { arbitrary: "payload", pooled: 999999 }, member);
      expect(posted.body).toEqual({ ok: true, webhook: true });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received).toEqual([]);

      const loaded = (await load(server, member)).body;
      const entry = { id: "rc1", date: "2026-11-21", at: "2026-11-21T00:00:00.000Z", userId: MEMBER_ID, pooled: 1000, toppedUp: 1, returned: 0, fromUnallocated: 250, movements: [{ catId: "c-a", before: 1000, amount: -1000, after: 0 }, { catId: "c-b", before: -1250, amount: 1250, after: 0 }] };
      expect((await save(server, member, { ...loaded, reconcileLog: [entry] })).status).toBe(200);
      for (let wait = 0; wait < 50 && received.length === 0; wait++) await new Promise((resolve) => setTimeout(resolve, 100));
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ event: "reconcile", currency: "AUD", entry: { id: "rc1", pooled: 10, fromUnallocated: 2.5 } });

      // Saving again without a new reconcile sends nothing more.
      const again = (await load(server, member)).body;
      expect((await save(server, member, { ...again, unallocatedBalance: 1 })).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received).toHaveLength(1);
    });
  } finally {
    hook.close();
  }
});

// ── F-28 ───────────────────────────────────────────────────────────────────
test("F-28: sessions are stored as hashes and older plain-token sessions keep working", async () => {
  const now = Date.now();
  const sessions = { "plain-legacy-token": { userId: MEMBER_ID, createdAt: now, expiresAt: now + 3600_000 } };
  await withServer({ sessions }, async (server) => {
    expect(server.read("sessions.json")).not.toHaveProperty("plain-legacy-token");
    expect((await request(server.port, "GET", "/api/data/version", undefined, "plain-legacy-token")).status).toBe(200);
    const auth = await token(server);
    const stored = JSON.stringify(server.read("sessions.json"));
    expect(stored).not.toContain(auth);
    expect(stored).toContain(sha256(auth));
  });
});

test("F-28: a new password longer than 72 bytes is refused with a clear message", async () => {
  await withServer({}, async (server) => {
    const auth = await token(server);
    const response = await request(server.port, "POST", "/api/auth/set-password", { currentPassword: OWNER_PASSWORD, newPassword: "x".repeat(73) }, auth);
    expect(response.status).toBe(400);
    expect(response.body.error).toContain("72 bytes");
    expect((await request(server.port, "POST", "/api/auth/set-password", { currentPassword: OWNER_PASSWORD, newPassword: "x".repeat(72) }, auth)).status).toBe(200);
  });
});

test("F-28: a data folder the server creates is owner-only", async () => {
  if (process.platform === "win32") return; // POSIX modes do not exist on Windows
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "byb-hardening-mode-"));
  const dataDir = path.join(parent, "data");
  const port = await freePort();
  const child = spawnServer(dataDir, port, {});
  try {
    await new Promise((resolve) => child.stdout.on("data", (chunk) => { if (String(chunk).includes("BYB! server running")) resolve(); }));
    expect(fs.statSync(dataDir).mode & 0o777).toBe(0o700);
  } finally {
    child.kill();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});
