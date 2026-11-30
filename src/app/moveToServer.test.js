import fs from "fs";
import os from "os";
import path from "path";
import net from "net";
import http from "http";
import bcrypt from "bcryptjs";
import { spawn } from "child_process";
import { moveBudgetToServer } from "./backup.js";
import { LOCAL_USER_ID, newPhoneBudget } from "./localApi.js";

// Moving a phone budget onto a real BYB! server (server.js, throwaway data
// folder), the way the iPhone app's "Move to a BYB! server" does it.
jest.setTimeout(120_000);
beforeEach(() => jest.useRealTimers());

const OWNER = "u-owner";
const MEMBER = "u-member";
const PASSWORD = "synthetic-pass";

// A minimal fetch over Node's http module: the test runs in the browser
// stand-in (jsdom), which has no fetch of its own.
function nodeFetch(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers: { ...headers, ...(body ? { "Content-Length": Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => resolve({
        ok: res.statusCode >= 200 && res.statusCode < 300,
        status: res.statusCode,
        json: async () => JSON.parse(text),
      }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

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

async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "byb-move-"));
  const budget = {
    transactions: [{ id: "old", date: "2026-01-01", amount: 100, type: "expense", categoryId: "c-old", addedBy: OWNER }],
    categories: [{ id: "c-old", name: "Old envelope", type: "expense" }],
    recurring: [], assets: [], transfers: [], reconcileLog: [], budgetHistory: [],
    users: [
      { id: OWNER, name: "Server Owner", role: "owner", colour: "#7FB069", hasSeenWelcome: true },
      { id: MEMBER, name: "Server Member", role: "member", colour: "#5F8A4F", hasSeenWelcome: true },
    ],
    unallocatedBalance: 0, moneyScale: 100, dataVersion: 7,
    settings: { currency: "AUD", locale: "en-AU", timeZone: "Australia/Melbourne" },
  };
  fs.writeFileSync(path.join(dataDir, "budget.json"), JSON.stringify(budget));
  const hash = bcrypt.hashSync(PASSWORD, 4);
  fs.writeFileSync(path.join(dataDir, "passwords.json"), JSON.stringify({ [OWNER]: hash, [MEMBER]: hash }));
  fs.writeFileSync(path.join(dataDir, "sessions.json"), "{}");
  const port = await freePort();
  const child = spawn(process.execPath, [path.resolve("server.js")], {
    cwd: path.resolve("."),
    env: { ...process.env, BYB_DATA_DIR: dataDir, BYB_PORT: String(port), BYB_BCRYPT_ROUNDS: "4", BYB_API_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Server did not start: ${output}`)), 15_000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("BYB! server running")) { clearTimeout(timeout); resolve(); }
    });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("exit", (code) => { clearTimeout(timeout); reject(new Error(`Server exited ${code}: ${output}`)); });
  });
  const url = `http://127.0.0.1:${port}`;
  return {
    url,
    read: () => JSON.parse(fs.readFileSync(path.join(dataDir, "budget.json"), "utf8")),
    async signIn(userId) {
      const res = await nodeFetch(`${url}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, password: PASSWORD }) });
      return (await res.json()).token;
    },
    stop() { child.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

function phoneBudget() {
  const doc = newPhoneBudget({ name: "Phone Person", currency: "GBP", timeZone: "Europe/London" });
  return {
    ...doc,
    dataVersion: 31,
    unallocatedBalance: 4200,
    categories: [{ id: "c-food", name: "Food", type: "expense", colour: "#7FB069", baseAmount: 30000, envelopeBalance: 1500, isAccumulating: false }],
    transactions: [{ id: "t1", date: "2026-11-02", amount: 2550, type: "expense", categoryId: "c-food", description: "Shop", addedBy: LOCAL_USER_ID, createdAt: "2026-11-02T00:00:00.000Z", allocations: [] }],
    recurring: [{ id: "r1", label: "Rent", amount: 5000, type: "expense", categoryId: "c-food", frequency: "monthly", nextDueDate: "2026-12-04", addedBy: LOCAL_USER_ID }],
    transfers: [{ id: "x1", date: "2026-11-05", fromId: "unallocated", toId: "c-food", amount: 2000, userId: LOCAL_USER_ID, kind: "fill" }],
    reconcileLog: [{ id: "rc1", date: "2026-11-06", at: "2026-11-06T00:00:00.000Z", userId: LOCAL_USER_ID, undoneAt: "2026-11-06T01:00:00.000Z", undoneBy: LOCAL_USER_ID, movements: [] }],
  };
}

test("the owner can move a phone budget onto the server: the budget is replaced, the server's people stay, and 'me' becomes the owner", async () => {
  const server = await startServer();
  try {
    const token = await server.signIn(OWNER);
    const result = await moveBudgetToServer({ budget: phoneBudget(), serverUrl: server.url, token, userId: OWNER, fetchImpl: nodeFetch });
    expect(result).toEqual({ ok: true });

    const saved = server.read();
    expect(saved.categories.map((c) => c.name)).toEqual(["Food"]);
    expect(saved.transactions.map((t) => t.id)).toEqual(["t1"]);
    expect(saved.unallocatedBalance).toBe(4200);
    // The server keeps its own people; the phone's person is not added.
    expect(saved.users.map((u) => u.id)).toEqual([OWNER, MEMBER]);
    // Everything the phone's person did is credited to the account that moved it.
    expect(saved.transactions[0].addedBy).toBe(OWNER);
    expect(saved.recurring[0].addedBy).toBe(OWNER);
    expect(saved.transfers[0].userId).toBe(OWNER);
    expect(saved.reconcileLog[0]).toEqual(expect.objectContaining({ userId: OWNER, undoneBy: OWNER }));
    expect(JSON.stringify(saved)).not.toContain(LOCAL_USER_ID);
    // The household's currency and time zone come across too.
    expect(saved.settings).toEqual(expect.objectContaining({ currency: "GBP", timeZone: "Europe/London" }));
  } finally {
    server.stop();
  }
});

test("a member can't replace the household's budget from a phone, and nothing changes", async () => {
  const server = await startServer();
  try {
    const token = await server.signIn(MEMBER);
    const result = await moveBudgetToServer({ budget: phoneBudget(), serverUrl: server.url, token, userId: MEMBER, fetchImpl: nodeFetch });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/owner or an admin/);
    expect(server.read().categories.map((c) => c.name)).toEqual(["Old envelope"]);
  } finally {
    server.stop();
  }
});

test("a signed-out phone is told to sign in again", async () => {
  const server = await startServer();
  try {
    const result = await moveBudgetToServer({ budget: phoneBudget(), serverUrl: server.url, token: "not-a-token", userId: OWNER, fetchImpl: nodeFetch });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/Sign in/) });
    expect(server.read().categories.map((c) => c.name)).toEqual(["Old envelope"]);
  } finally {
    server.stop();
  }
});
