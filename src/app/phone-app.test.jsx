import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LOCAL_TOKEN, LOCAL_USER_ID, createLocalApi, newPhoneBudget } from "./localApi.js";
import { checkServer, clearConnection, installFetchRouting, normaliseServerAddress, readConnection, writeConnection } from "./connection.js";
import { BACKUP_FORMAT, makeBackup, readBackup } from "./backup.js";
import { createBrowserStore } from "./deviceStore.js";
import { AppShell } from "./AppShell.jsx";

// The iPhone app (App Store build): its own pieces, then the screens that use
// them. Everything here runs in a browser stand-in; nothing native is loaded.

function memoryStore(doc = null) {
  let saved = doc ? JSON.parse(JSON.stringify(doc)) : null;
  return {
    load: async () => (saved ? JSON.parse(JSON.stringify(saved)) : null),
    save: async (next) => { saved = JSON.parse(JSON.stringify(next)); },
    peek: () => saved,
  };
}

const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ── Phone mode: the stand-in for the server ────────────────────────────────
describe("phone mode answers the app's requests from the phone", () => {
  test("a new phone budget has one person, the chosen currency and time zone, and no envelopes yet", () => {
    const doc = newPhoneBudget({ name: "  Sam ", currency: "GBP", timeZone: "Europe/London" });
    expect(doc.users).toEqual([expect.objectContaining({ id: LOCAL_USER_ID, name: "Sam", role: "owner" })]);
    expect(doc.settings).toEqual(expect.objectContaining({ currency: "GBP", locale: "en-GB", timeZone: "Europe/London" }));
    expect(doc.categories).toEqual([]);
    expect(doc.moneyScale).toBe(100);
    expect(newPhoneBudget({}).users[0].name).toBe("Me");
  });

  test("saving moves the save counter on; a stale save is refused with 409 and changes nothing", async () => {
    const store = memoryStore(newPhoneBudget({ name: "Sam", currency: "AUD" }));
    const api = createLocalApi(store, { version: "9.9.9" });

    expect(await api("/api/health")).toEqual({ status: 200, body: { ok: true, version: "9.9.9" } });
    const loaded = await api("/api/data");
    expect(loaded.status).toBe(200);
    expect(loaded.body.dataVersion).toBe(1);

    const first = await api("/api/data", post({ ...loaded.body, unallocatedBalance: 5000 }));
    expect(first).toEqual({ status: 200, body: { ok: true, dataVersion: 2 } });

    const stale = await api("/api/data", post({ ...loaded.body, unallocatedBalance: 1 }));
    expect(stale.status).toBe(409);
    expect(stale.body.dataVersion).toBe(2);
    expect(store.peek().unallocatedBalance).toBe(5000);
    expect((await api("/api/data/version")).body).toEqual({ dataVersion: 2 });
  });

  test("a budget save cannot change the phone's person or settings", async () => {
    const store = memoryStore(newPhoneBudget({ name: "Sam", currency: "AUD" }));
    const api = createLocalApi(store);
    const doc = (await api("/api/data")).body;
    await api("/api/data", post({ ...doc, users: [{ id: "x", name: "Intruder", role: "owner" }], settings: { currency: "JPY" } }));
    expect(store.peek().users[0].name).toBe("Sam");
    expect(store.peek().settings.currency).toBe("AUD");
  });

  test("two saves sent at once are handled one after the other: one lands, one is told to reload", async () => {
    const store = memoryStore(newPhoneBudget({ name: "Sam" }));
    const api = createLocalApi(store);
    const doc = (await api("/api/data")).body;
    const results = await Promise.all([
      api("/api/data", post({ ...doc, unallocatedBalance: 100 })),
      api("/api/data", post({ ...doc, unallocatedBalance: 200 })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(store.peek().unallocatedBalance).toBe(100);
  });

  test("name, household settings and welcome are kept; settings move the save counter, the name does not", async () => {
    const store = memoryStore(newPhoneBudget({ name: "Sam", currency: "AUD" }));
    const api = createLocalApi(store);

    expect((await api("/api/auth/update-profile", post({ name: "Samira" }))).status).toBe(200);
    expect((await api("/api/auth/update-profile", post({ name: "" }))).status).toBe(400);
    await api("/api/auth/welcome-seen", post({}));
    expect(store.peek().users[0]).toEqual(expect.objectContaining({ name: "Samira", hasSeenWelcome: true }));
    expect(store.peek().dataVersion).toBe(1);

    const changed = await api("/api/admin/settings", post({ currency: "CAD", timeZone: "America/Toronto" }));
    expect(changed.status).toBe(200);
    expect(changed.body.dataVersion).toBe(2);
    expect(store.peek().settings).toEqual(expect.objectContaining({ currency: "CAD", locale: "en-CA", timeZone: "America/Toronto" }));
    expect((await api("/api/admin/settings", post({ currency: "XXX" }))).status).toBe(400);

    expect((await api("/api/users")).body.users).toEqual([{ id: LOCAL_USER_ID, name: "Samira", colour: "#7FB069" }]);
    expect((await api("/api/setup-status")).body.needsSetup).toBe(false);
  });

  test("things that need a server or several people are refused with a plain explanation", async () => {
    const api = createLocalApi(memoryStore(newPhoneBudget({ name: "Sam" })));
    for (const path of ["/api/admin/add-user", "/api/admin/reset-password", "/api/auth/set-password", "/api/auth/login"]) {
      const result = await api(path, post({}));
      expect(result.status).toBe(400);
      expect(result.body.error).toMatch(/on this phone/);
    }
    expect((await api("/api/data", { method: "POST", body: "{not json" })).status).toBe(400);
  });

  test("with no budget on the phone, requests say so instead of inventing one", async () => {
    const api = createLocalApi(memoryStore(null));
    expect((await api("/api/data")).status).toBe(404);
    expect((await api("/api/health")).status).toBe(200);
  });
});

// ── Server addresses and routing ────────────────────────────────────────────
describe("connecting to a server", () => {
  test.each([
    ["100.101.102.103:30473", "http://100.101.102.103:30473"],
    ["  192.168.0.64:3001/#/dashboard ", "http://192.168.0.64:3001"],
    ["zion.tail1234.ts.net", "https://zion.tail1234.ts.net"],
    ["https://budget.example.com/", "https://budget.example.com"],
    ["HTTP://Nas.local:30473/x", "http://nas.local:30473"],
  ])("%s becomes %s", (typed, url) => {
    expect(normaliseServerAddress(typed)).toEqual({ url });
  });

  test("an empty or broken address gets an explanation, not a guess", () => {
    expect(normaliseServerAddress("").error).toMatch(/Enter/);
    expect(normaliseServerAddress("http://").error).toBeTruthy();
    expect(normaliseServerAddress("bad address with spaces").error).toBeTruthy();
  });

  test("the server check tells a BYB! server from anything else, and mentions Tailscale when nothing answers", async () => {
    const answer = (status, body) => async () => ({ ok: status < 300, status, json: async () => body });
    expect(await checkServer("http://x", answer(200, { ok: true, version: "1.0.1" }))).toEqual({ ok: true, version: "1.0.1" });
    expect((await checkServer("http://x", answer(200, { hello: "router" }))).error).toMatch(/isn't BYB!/);
    expect((await checkServer("http://x", answer(404, {}))).error).toMatch(/error 404/);
    expect((await checkServer("http://x", async () => { throw new TypeError("offline"); })).error).toMatch(/Tailscale/);
  });

  test("routing sends /api to the chosen server and leaves everything else alone", async () => {
    const calls = [];
    const win = { fetch: async (input) => { calls.push(input); return { ok: true }; } };
    const undo = installFetchRouting({ mode: "server", url: "http://100.1.2.3:30473" }, win);
    await win.fetch("/api/data", { headers: {} });
    await win.fetch("/logo.png");
    await win.fetch("http://other.example/api/x");
    expect(calls).toEqual(["http://100.1.2.3:30473/api/data", "/logo.png", "http://other.example/api/x"]);
    undo();
    await win.fetch("/api/data");
    expect(calls[3]).toBe("/api/data");
  });

  test("in phone mode /api is answered on the phone with a normal-looking response", async () => {
    const win = { fetch: jest.fn() };
    installFetchRouting({ mode: "phone", localApi: createLocalApi(memoryStore(newPhoneBudget({ name: "Sam" }))) }, win);
    const res = await win.fetch("/api/data/version");
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.json()).toEqual({ dataVersion: 1 });
    expect(JSON.parse(await res.text())).toEqual({ dataVersion: 1 });
    expect(win.fetch).toBeDefined();
  });

  test("changing where the budget lives also forgets the sign-in", () => {
    localStorage.setItem("byb_token", "t");
    localStorage.setItem("byb_user", "u");
    writeConnection({ mode: "server", url: "http://a:1" });
    expect(readConnection()).toEqual({ mode: "server", url: "http://a:1" });
    clearConnection();
    expect(readConnection()).toBeNull();
    expect(localStorage.getItem("byb_token")).toBeNull();
    expect(localStorage.getItem("byb_user")).toBeNull();
    localStorage.setItem("byb_app_connection", "{oops");
    expect(readConnection()).toBeNull();
  });
});

// ── Backups ────────────────────────────────────────────────────────────────
describe("backup files", () => {
  test("a backup reads back as the same budget, without the save counter", () => {
    const doc = { ...newPhoneBudget({ name: "Sam" }), dataVersion: 42, unallocatedBalance: 1234 };
    const backup = makeBackup(doc, { appVersion: "1.0.1", now: new Date("2026-11-30T10:00:00Z") });
    expect(backup).toEqual(expect.objectContaining({ format: BACKUP_FORMAT, formatVersion: 1, appVersion: "1.0.1", savedAt: "2026-11-30T10:00:00.000Z" }));
    const read = readBackup(JSON.stringify(backup));
    expect(read.ok).toBe(true);
    expect(read.budget.unallocatedBalance).toBe(1234);
    expect(read.budget.dataVersion).toBeUndefined();
  });

  test("anything that isn't a usable backup is turned away with a reason", () => {
    const good = makeBackup(newPhoneBudget({ name: "Sam" }));
    const variant = (change) => JSON.stringify(change(JSON.parse(JSON.stringify(good))));
    expect(readBackup("not json").error).toMatch(/isn't a BYB! backup/);
    expect(readBackup(JSON.stringify({ transactions: [] })).error).toMatch(/isn't a BYB! backup/);
    expect(readBackup(variant((b) => ({ ...b, formatVersion: 2 }))).error).toMatch(/newer version/);
    expect(readBackup(variant((b) => { b.budget.moneyScale = 1; return b; })).error).toMatch(/unknown format/);
    expect(readBackup(variant((b) => { b.budget.transactions = "x"; return b; })).error).toMatch(/damaged/);
    expect(readBackup(variant((b) => { b.budget.users = []; return b; })).error).toMatch(/no people/);
  });
});

// ── The app's screens ───────────────────────────────────────────────────────
describe("the iPhone app's screens", () => {
  let reload;
  const realLocation = window.location;

  beforeEach(() => {
    localStorage.clear();
    reload = jest.fn();
    delete window.location;
    window.location = { ...realLocation, reload, pathname: "/", search: "", hash: "", href: "http://localhost/" };
    global.fetch = jest.fn(async () => { throw new TypeError("no network in tests"); });
  });

  afterEach(() => {
    window.location = realLocation;
  });

  test("first open asks where to keep the budget", async () => {
    render(<AppShell />);
    expect(await screen.findByTestId("choose-phone")).toHaveTextContent("Just this phone");
    expect(screen.getByTestId("choose-server")).toHaveTextContent("My BYB! server");
    // The future price and the free self-hosted option, with no pop-up or gate.
    expect(screen.getByTestId("pricing-note")).toHaveTextContent("free for now");
    expect(screen.getByTestId("pricing-note")).toHaveTextContent("yearly subscription is coming to the iPhone app later, with the first 3 months free");
    expect(screen.getByTestId("pricing-note")).not.toHaveTextContent("$");
    expect(screen.getByTestId("pricing-note")).toHaveTextContent("Nothing is charged unless you choose to subscribe");
    expect(screen.getByTestId("repo-link")).toHaveAttribute("href", "https://github.com/johnrbrady/byb-budget");
  });

  test("'Just this phone' needs a name, then saves a new budget on the phone and remembers the choice", async () => {
    render(<AppShell />);
    fireEvent.click(await screen.findByTestId("choose-phone"));
    fireEvent.click(screen.getByTestId("phone-start"));
    expect(await screen.findByRole("alert")).toHaveTextContent("what to call you");

    fireEvent.change(screen.getByTestId("phone-name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByTestId("phone-currency"), { target: { value: "CAD" } });
    await act(async () => { fireEvent.click(screen.getByTestId("phone-start")); });

    const saved = await createBrowserStore().load();
    expect(saved.users[0].name).toBe("Sam");
    expect(saved.settings.currency).toBe("CAD");
    expect(readConnection()).toEqual({ mode: "phone" });
    expect(reload).toHaveBeenCalled();
  });

  test("a server address that doesn't answer explains Tailscale and saves nothing", async () => {
    render(<AppShell />);
    fireEvent.click(await screen.findByTestId("choose-server"));
    fireEvent.change(screen.getByTestId("server-address"), { target: { value: "100.64.0.9:30473" } });
    await act(async () => { fireEvent.click(screen.getByTestId("server-connect")); });
    expect(await screen.findByTestId("server-error")).toHaveTextContent(/Tailscale/);
    expect(readConnection()).toBeNull();

    fireEvent.click(screen.getByTestId("open-guide"));
    expect(await screen.findByTestId("tailscale-guide")).toBeInTheDocument();
  });

  test("a BYB! server that answers is remembered, with its address tidied", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, version: "1.0.1" }) }));
    render(<AppShell />);
    fireEvent.click(await screen.findByTestId("choose-server"));
    fireEvent.change(screen.getByTestId("server-address"), { target: { value: "100.64.0.9:30473/" } });
    await act(async () => { fireEvent.click(screen.getByTestId("server-connect")); });
    await waitFor(() => expect(readConnection()).toEqual({ mode: "server", url: "http://100.64.0.9:30473" }));
    expect(global.fetch).toHaveBeenCalledWith("http://100.64.0.9:30473/api/health", expect.anything());
    expect(reload).toHaveBeenCalled();
  });

  test("server mode: sign-in shows which server, and 'Change server' goes back to the start", async () => {
    writeConnection({ mode: "server", url: "http://100.64.0.9:30473" });
    const seen = [];
    global.fetch = jest.fn(async (url) => {
      seen.push(url);
      if (String(url).endsWith("/api/users")) return { ok: true, status: 200, json: async () => ({ users: [{ id: "u-a", name: "Alex", colour: "#7FB069" }] }) };
      return { ok: true, status: 200, json: async () => ({ needsSetup: false }) };
    });
    render(<AppShell />);
    expect(await screen.findByTestId("login-server")).toHaveTextContent("http://100.64.0.9:30473");
    expect(await screen.findByText("Alex")).toBeInTheDocument();
    expect(seen).toContain("http://100.64.0.9:30473/api/users");

    fireEvent.click(screen.getByTestId("login-change-server"));
    expect(readConnection()).toBeNull();
    expect(reload).toHaveBeenCalled();
  });

  test("phone mode opens the budget straight away, saves on the phone, and Settings shows the phone's options", async () => {
    const doc = newPhoneBudget({ name: "Sam", currency: "AUD" });
    doc.users[0].hasSeenWelcome = true;
    await createBrowserStore().save(doc);
    writeConnection({ mode: "phone" });
    localStorage.setItem("byb_welcomed", "1");
    localStorage.setItem(`byb_named_${LOCAL_USER_ID}`, "1");

    const network = global.fetch;
    render(<AppShell />);
    fireEvent.click(await screen.findByTestId("settings-btn", {}, { timeout: 5000 }));
    expect(localStorage.getItem("byb_token")).toBe(LOCAL_TOKEN);

    expect(await screen.findByTestId("app-settings")).toBeInTheDocument();
    expect(screen.getByTestId("app-where")).toHaveTextContent("kept on this phone only");
    expect(screen.getByTestId("app-backup")).toBeInTheDocument();
    expect(screen.getByTestId("app-move")).toBeInTheDocument();
    expect(screen.getByTestId("app-switch")).toHaveTextContent("Use a server instead");
    expect(screen.getByTestId("pricing-note")).toHaveTextContent("web version is free");
    // One person, no passwords: none of the sign-in or household-member tools.
    expect(screen.queryByText("Change password")).not.toBeInTheDocument();
    expect(screen.queryByText("User management")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-sign-out")).not.toBeInTheDocument();
    // No Face ID in a browser, so no lock button.
    expect(screen.queryByTestId("app-lock")).not.toBeInTheDocument();

    // A change made in Settings lands in the phone's own storage.
    fireEvent.change(screen.getByPlaceholderText("Display name"), { target: { value: "Samira" } });
    await act(async () => { fireEvent.click(screen.getByText("Save name")); });
    await waitFor(async () => expect((await createBrowserStore().load()).users[0].name).toBe("Samira"));
    // Nothing went to the network: the phone answered every request itself.
    expect(network).not.toHaveBeenCalled();
  });

  test("restoring a backup from Settings asks first, then replaces the phone's budget", async () => {
    const doc = newPhoneBudget({ name: "Sam" });
    doc.users[0].hasSeenWelcome = true;
    await createBrowserStore().save(doc);
    writeConnection({ mode: "phone" });
    localStorage.setItem("byb_welcomed", "1");
    localStorage.setItem(`byb_named_${LOCAL_USER_ID}`, "1");

    render(<AppShell />);
    fireEvent.click(await screen.findByTestId("settings-btn", {}, { timeout: 5000 }));
    await screen.findByTestId("app-settings");

    const backup = makeBackup({ ...newPhoneBudget({ name: "From backup" }), unallocatedBalance: 777 });
    const file = { text: async () => JSON.stringify(backup) };
    await act(async () => { fireEvent.change(screen.getByTestId("app-restore-file"), { target: { files: [file] } }); });
    await act(async () => { fireEvent.click(await screen.findByTestId("confirm-ok")); });

    await waitFor(async () => expect((await createBrowserStore().load()).users[0].name).toBe("From backup"));
    const restored = await createBrowserStore().load();
    expect(restored.unallocatedBalance).toBe(777);
    expect(restored.dataVersion).toBeGreaterThan(doc.dataVersion);
    expect(reload).toHaveBeenCalled();
  });
});
