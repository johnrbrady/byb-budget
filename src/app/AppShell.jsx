// ─────────────────────────────────────────────────────────────────────────────
// The phone app's outer layer. Before the budget screens appear it asks how
// this phone should keep the budget ("Just this phone" or "My BYB! server"),
// sets that up, applies the optional Face ID lock, and then shows the same
// budget app the web version runs, with its /api requests routed to the
// chosen place (connection.js).
// ─────────────────────────────────────────────────────────────────────────────

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Root } from "../main.jsx";
import { AppContext } from "./appContext.js";
import { TailscaleGuide } from "./TailscaleGuide.jsx";
import { PRIVACY_URL } from "./links.js";
import { PricingNote } from "./PricingNote.jsx";
import { checkServer, clearConnection, installFetchRouting, normaliseServerAddress, readConnection, writeConnection } from "./connection.js";
import { createDeviceStore } from "./deviceStore.js";
import { LOCAL_TOKEN, LOCAL_USER_ID, createLocalApi, newPhoneBudget } from "./localApi.js";
import { makeBackup, moveBudgetToServer, readBackup, shareBackup } from "./backup.js";
import { RELOCK_AFTER_MS, lockEnabled, lockSupport, setLockEnabled, unlock, watchAppReturns } from "./lock.js";
import { CURRENCIES, DEFAULT_SETTINGS } from "../lib/utils.js";

const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";

function deviceTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_SETTINGS.timeZone; } catch { return DEFAULT_SETTINGS.timeZone; }
}
function allTimeZones() {
  try { return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []; } catch { return []; }
}
function guessCurrency() {
  try {
    const region = (navigator.language || "").split("-")[1]?.toUpperCase();
    const byRegion = { US: "USD", GB: "GBP", JP: "JPY", CN: "CNY", AU: "AUD", CA: "CAD", IE: "EUR", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR" };
    return byRegion[region] || DEFAULT_SETTINGS.currency;
  } catch { return DEFAULT_SETTINGS.currency; }
}

// ── Shared look ─────────────────────────────────────────────────────────────
const page = {
  minHeight: "100vh", boxSizing: "border-box", background: "var(--byb-surface-alt)", color: "var(--byb-text)",
  fontFamily: "var(--byb-font)", padding: "max(24px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))",
};
const column = { maxWidth: 480, margin: "0 auto" };
const card = { background: "var(--byb-surface)", border: "1px solid var(--byb-border)", borderRadius: 14, padding: 18, boxShadow: "var(--byb-elev-1)" };
const primary = {
  width: "100%", minHeight: 48, border: 0, borderRadius: 10, background: "var(--byb-primary-strong)", color: "var(--byb-on-primary)",
  fontWeight: 700, fontSize: 16, cursor: "pointer",
};
const secondary = { ...primary, background: "transparent", color: "var(--byb-primary-strong)", border: "1.5px solid var(--byb-primary-strong)" };
const link = { background: "none", border: 0, color: "var(--byb-primary-strong)", fontWeight: 600, fontSize: 15, padding: "10px 0", minHeight: 44, cursor: "pointer", textAlign: "left" };
const label = { display: "block", fontSize: 13, fontWeight: 700, letterSpacing: 0.3, textTransform: "uppercase", color: "var(--byb-text-muted)", margin: "14px 0 6px" };
const input = {
  width: "100%", boxSizing: "border-box", minHeight: 48, padding: "10px 12px", fontSize: 16, borderRadius: 10,
  border: "1px solid var(--byb-border-strong)", background: "var(--byb-surface)", color: "var(--byb-text)",
};
const problem = { color: "var(--byb-over-text)", fontSize: 15, lineHeight: 1.5, marginTop: 10 };
const body = { fontSize: 15, lineHeight: 1.55, margin: "0 0 10px" };

function Header({ title, subtitle }) {
  return (
    <div style={{ textAlign: "center", margin: "12px 0 22px" }}>
      <img src="/logo.png" alt="" width="72" height="72" style={{ borderRadius: 16 }} />
      <h1 style={{ fontSize: 26, margin: "12px 0 6px" }}>{title}</h1>
      {subtitle && <p style={{ ...body, color: "var(--byb-text-muted)", margin: 0 }}>{subtitle}</p>}
    </div>
  );
}

// ── Start: choose where the budget lives ───────────────────────────────────
function Choice({ testId, title, children, onClick }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick}
      style={{ ...card, width: "100%", textAlign: "left", cursor: "pointer", marginBottom: 12, color: "var(--byb-text)", font: "inherit" }}>
      <strong style={{ display: "block", fontSize: 18, marginBottom: 6 }}>{title}</strong>
      <span style={{ display: "block", fontSize: 15, lineHeight: 1.5, color: "var(--byb-text-muted)" }}>{children}</span>
    </button>
  );
}

function StartScreen({ hasPhoneBudget, onPhone, onServer }) {
  return (
    <div style={page}><div style={column}>
      <Header title="Welcome to BYB!" subtitle="Ban' Yuh Belly Budgeting" />
      <p style={{ ...body, textAlign: "center" }}>Where should BYB! keep your budget?</p>
      <Choice testId="choose-phone" title={hasPhoneBudget ? "Keep using this phone" : "Just this phone"} onClick={onPhone}>
        {hasPhoneBudget
          ? "Your budget is still on this phone. Carry on where you left off."
          : "Your budget stays on this iPhone. No server, no account, no sign-in. Best for one person. You can move it to a server later."}
      </Choice>
      <Choice testId="choose-server" title="My BYB! server" onClick={onServer}>
        Connect to a BYB! server, such as one on your TrueNAS, so everyone in the household shares one budget. Works away from home with Tailscale.
      </Choice>
      <PricingNote style={{ ...body, textAlign: "center", fontSize: 13, color: "var(--byb-text-muted)", margin: "4px 0 12px" }} linkStyle={{ color: "var(--byb-primary-text)" }} />
      <p style={{ ...body, textAlign: "center", fontSize: 13 }}>
        <a data-testid="start-privacy" href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--byb-primary-text)" }}>Privacy policy</a>
      </p>
    </div></div>
  );
}

// ── Phone setup ─────────────────────────────────────────────────────────────
function PhoneSetup({ onCreate, onRestore, onBack }) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState(guessCurrency);
  const [timeZone, setTimeZone] = useState(deviceTimeZone);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const zones = allTimeZones();
  const fileRef = useRef(null);

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setError("Tell us what to call you."); return; }
    setBusy(true);
    await onCreate({ name: name.trim(), currency, timeZone });
  };
  const restore = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    const result = await onRestore(await file.text());
    if (!result.ok) setError(result.error);
  };

  return (
    <div style={page}><div style={column}>
      <button type="button" style={link} onClick={onBack}>‹ Back</button>
      <Header title="Your budget, on this phone" subtitle="A few details and you're in." />
      <form style={card} onSubmit={create}>
        <label style={{ ...label, marginTop: 0 }} htmlFor="phone-name">Your name</label>
        <input id="phone-name" data-testid="phone-name" style={input} value={name} maxLength={50} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        <label style={label} htmlFor="phone-currency">Currency</label>
        <select id="phone-currency" data-testid="phone-currency" style={input} value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
        </select>
        <label style={label} htmlFor="phone-tz">Time zone</label>
        {zones.length ? (
          <select id="phone-tz" style={input} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
        ) : (
          <input id="phone-tz" style={input} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
        )}
        {error && <div role="alert" style={problem}>{error}</div>}
        <button type="submit" data-testid="phone-start" style={{ ...primary, marginTop: 18 }} disabled={busy}>{busy ? "Setting up…" : "Start my budget"}</button>
      </form>
      <p style={{ ...body, color: "var(--byb-text-muted)", marginTop: 16 }}>Moving from another phone? Restore the backup you saved there.</p>
      <button type="button" style={secondary} onClick={() => fileRef.current?.click()}>Restore from a backup</button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="phone-restore-file" onChange={restore} />
    </div></div>
  );
}

// ── Server address ──────────────────────────────────────────────────────────
function ServerSetup({ initial = "", title = "Connect to your server", action = "Connect", onConnected, onBack, onGuide }) {
  const [address, setAddress] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const connect = async (e) => {
    e.preventDefault();
    setError("");
    const parsed = normaliseServerAddress(address);
    if (parsed.error) { setError(parsed.error); return; }
    setBusy(true);
    const result = await checkServer(parsed.url);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    onConnected(parsed.url, result.version);
  };

  return (
    <div style={page}><div style={column}>
      <button type="button" style={link} onClick={onBack}>‹ Back</button>
      <Header title={title} subtitle="The address of the BYB! server your household uses." />
      <form style={card} onSubmit={connect}>
        <label style={{ ...label, marginTop: 0 }} htmlFor="server-address">Server address</label>
        <input id="server-address" data-testid="server-address" style={input} value={address} onChange={(e) => setAddress(e.target.value)}
          placeholder="100.101.102.103:30473" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <p style={{ ...body, fontSize: 14, color: "var(--byb-text-muted)", marginTop: 8 }}>
          The address and port, like <code>100.101.102.103:30473</code> (Tailscale) or <code>192.168.0.64:30473</code> (home Wi-Fi only).
        </p>
        {error && <div role="alert" data-testid="server-error" style={problem}>{error}</div>}
        <button type="submit" data-testid="server-connect" style={{ ...primary, marginTop: 12 }} disabled={busy}>{busy ? "Checking…" : action}</button>
      </form>
      <div style={{ ...card, marginTop: 16 }}>
        <strong style={{ display: "block", fontSize: 16, marginBottom: 6 }}>Want it to work away from home?</strong>
        <p style={{ ...body, color: "var(--byb-text-muted)" }}>Your server sits on your home network. Tailscale, a free app, lets this phone reach it from anywhere, privately.</p>
        <button type="button" data-testid="open-guide" style={link} onClick={onGuide}>How to set up Tailscale ›</button>
      </div>
    </div></div>
  );
}

// ── Moving a phone budget to a server ───────────────────────────────────────
function MoveToServer({ store, onDone, onCancel, onGuide }) {
  const [step, setStep] = useState("address"); // address → signin → confirm → done
  const [serverUrl, setServerUrl] = useState("");
  const [people, setPeople] = useState([]);
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const connected = async (url) => {
    setServerUrl(url);
    setError("");
    try {
      const res = await fetch(`${url}/api/users`);
      const list = (await res.json()).users || [];
      setPeople(list);
      setUserId(list[0]?.id || "");
      setStep("signin");
    } catch { setError("Connected, but couldn't list the server's people. Try again."); }
  };

  const signIn = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch(`${serverUrl}/api/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, password }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.token) setError(result.error || "That password didn't work.");
      else if (result.mustChangePassword) setError("This account has a temporary password. Sign in on the server's web page once to choose your own, then try again.");
      else { setToken(result.token); setStep("confirm"); }
    } catch { setError("Couldn't reach the server. Check Tailscale is on, then try again."); }
    setBusy(false);
  };

  const move = async () => {
    setBusy(true); setError("");
    const budget = await store.load();
    const result = budget ? await moveBudgetToServer({ budget, serverUrl, token, userId }) : { ok: false, error: "There's no budget on this phone to move." };
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setStep("done");
  };

  if (step === "address") {
    return <ServerSetup title="Move to a server" action="Next" onConnected={connected} onBack={onCancel} onGuide={onGuide} />;
  }
  return (
    <div style={page}><div style={column}>
      <button type="button" style={link} onClick={onCancel}>‹ Cancel</button>
      <Header title="Move to a server" subtitle={serverUrl} />
      {step === "signin" && (
        <form style={card} onSubmit={signIn}>
          <p style={body}>Sign in as the server's owner or an admin.</p>
          <label style={label} htmlFor="move-user">Who are you?</label>
          <select id="move-user" style={input} value={userId} onChange={(e) => setUserId(e.target.value)}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <label style={label} htmlFor="move-password">Password</label>
          <input id="move-password" type="password" style={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          {error && <div role="alert" style={problem}>{error}</div>}
          <button type="submit" style={{ ...primary, marginTop: 16 }} disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
      )}
      {step === "confirm" && (
        <div style={card}>
          <p style={body}><strong>This replaces the budget on that server</strong> with the one on this phone: envelopes, transactions, bills, everything. The server's people and passwords stay as they are.</p>
          <p style={{ ...body, color: "var(--byb-text-muted)" }}>Use this for a new, empty server. If the server already has a budget you want, cancel now.</p>
          {error && <div role="alert" style={problem}>{error}</div>}
          <button type="button" data-testid="move-confirm" style={{ ...primary, marginTop: 8, background: "var(--byb-over-text)" }} onClick={move} disabled={busy}>
            {busy ? "Moving…" : "Replace the server's budget"}
          </button>
        </div>
      )}
      {step === "done" && (
        <div style={card}>
          <p style={body}><strong>Done.</strong> Your budget is on the server now.</p>
          <p style={{ ...body, color: "var(--byb-text-muted)" }}>Switch this phone over so you're both looking at the same budget. A copy stays on this phone, untouched, in case you ever need it.</p>
          <button type="button" style={primary} onClick={() => onDone(serverUrl, token, userId)}>Use the server on this phone</button>
          <button type="button" style={{ ...link, width: "100%", textAlign: "center" }} onClick={onCancel}>Not now</button>
        </div>
      )}
    </div></div>
  );
}

// ── Lock screen ─────────────────────────────────────────────────────────────
function LockScreen({ label: lockLabel, onUnlock }) {
  return (
    <div style={{ ...page, display: "grid", placeItems: "center" }}>
      <div style={{ ...column, textAlign: "center" }}>
        <Header title="BYB! is locked" />
        <button type="button" data-testid="unlock" style={primary} onClick={onUnlock}>Unlock with {lockLabel}</button>
      </div>
    </div>
  );
}

// ── The shell ───────────────────────────────────────────────────────────────
export function AppShell() {
  const [connection, setConnection] = useState(() => readConnection());
  const [screen, setScreen] = useState("loading"); // loading | start | phone-setup | server-setup | guide | move | locked | ready
  const [returnTo, setReturnTo] = useState("start");
  const [store, setStore] = useState(null);
  const [hasPhoneBudget, setHasPhoneBudget] = useState(false);
  const [lock, setLock] = useState({ available: false, label: "Face ID", enabled: lockEnabled() });
  const routedRef = useRef(false);

  // Storage and lock support first, then decide the first screen.
  useEffect(() => {
    let live = true;
    (async () => {
      const s = await createDeviceStore();
      const existing = await s.load();
      const support = await lockSupport();
      if (!live) return;
      setStore(s);
      setHasPhoneBudget(Boolean(existing));
      setLock((l) => ({ ...l, ...support, enabled: l.enabled && support.available }));
      const conn = readConnection();
      if (!conn || (conn.mode === "phone" && !existing)) setScreen("start");
      else setScreen(lockEnabled() && support.available ? "locked" : "ready");
    })();
    return () => { live = false; };
  }, []);

  // Route /api once, when the budget screens first appear. Changing where the
  // budget lives reloads the app, so a route is never swapped under live screens.
  if (screen === "ready" && connection && store && !routedRef.current) {
    routedRef.current = true;
    installFetchRouting(connection.mode === "phone"
      ? { mode: "phone", localApi: createLocalApi(store, { version: APP_VERSION }) }
      : { mode: "server", url: connection.url });
    if (connection.mode === "phone") {
      localStorage.setItem("byb_token", LOCAL_TOKEN);
      localStorage.setItem("byb_user", LOCAL_USER_ID);
    }
  }

  // Re-lock after a minute away.
  useEffect(() => {
    if (!lock.enabled) return undefined;
    let stop = () => {};
    watchAppReturns((awayMs) => { if (awayMs >= RELOCK_AFTER_MS) setScreen((s) => (s === "ready" ? "locked" : s)); }).then((fn) => { stop = fn; });
    return () => stop();
  }, [lock.enabled]);

  const choose = useCallback((next) => {
    writeConnection(next);
    // A fresh start for the budget screens: no state from another household.
    window.location.reload();
  }, []);

  const createPhoneBudget = async (details) => {
    await store.save(newPhoneBudget(details));
    clearConnection();
    choose({ mode: "phone" });
  };
  const restoreIntoPhone = async (text) => {
    const result = readBackup(text);
    if (!result.ok) return result;
    await store.save({ ...result.budget, dataVersion: (Date.now() % 1_000_000) + 1 });
    clearConnection();
    choose({ mode: "phone" });
    return { ok: true };
  };

  const context = useMemo(() => ({
    connection,
    appVersion: APP_VERSION,
    changeConnection: () => { clearConnection(); setConnection(null); window.location.reload(); },
    saveBackup: async () => {
      const doc = await store.load();
      if (!doc) throw new Error("No budget on this phone to back up");
      return shareBackup(makeBackup(doc, { appVersion: APP_VERSION }));
    },
    restoreBackup: async (text) => {
      const result = readBackup(text);
      if (!result.ok) return result;
      const current = await store.load();
      await store.save({ ...result.budget, dataVersion: (current?.dataVersion || 0) + 1 });
      window.location.reload();
      return { ok: true };
    },
    startMoveToServer: () => setScreen("move"),
    openTailscaleGuide: () => { setReturnTo("ready"); setScreen("guide"); },
    lock: {
      ...lock,
      setEnabled: async (on) => {
        const result = await setLockEnabled(on);
        if (result.ok) setLock((l) => ({ ...l, enabled: on }));
        return result;
      },
    },
  }), [connection, store, lock]);

  if (screen === "loading") return <div style={page} />;

  const guide = <div style={page}><TailscaleGuide onBack={() => setScreen(returnTo)} /></div>;

  // Once the budget screens are up they stay mounted, so a change waiting to
  // save is never dropped: the guide, the move flow and the lock cover them.
  if (routedRef.current) {
    let cover = null;
    if (screen === "guide") cover = guide;
    else if (screen === "locked") cover = <LockScreen label={lock.label} onUnlock={async () => { if (await unlock()) setScreen("ready"); }} />;
    else if (screen === "move") {
      cover = <MoveToServer store={store} onCancel={() => setScreen("ready")} onGuide={() => { setReturnTo("move"); setScreen("guide"); }}
        onDone={(url, token, userId) => {
          clearConnection();
          writeConnection({ mode: "server", url });
          localStorage.setItem("byb_token", token);
          localStorage.setItem("byb_user", userId);
          window.location.reload();
        }} />;
    }
    return (
      <AppContext.Provider value={context}>
        <div aria-hidden={cover ? "true" : undefined} style={cover ? { visibility: "hidden" } : undefined}><Root /></div>
        {cover && <div data-testid="app-cover" style={{ position: "fixed", inset: 0, zIndex: 10000, overflowY: "auto" }}>{cover}</div>}
      </AppContext.Provider>
    );
  }

  if (screen === "guide") return guide;
  if (screen === "start") {
    return <StartScreen hasPhoneBudget={hasPhoneBudget}
      onPhone={() => (hasPhoneBudget ? choose({ mode: "phone" }) : setScreen("phone-setup"))}
      onServer={() => setScreen("server-setup")} />;
  }
  if (screen === "phone-setup") {
    return <PhoneSetup onCreate={createPhoneBudget} onRestore={restoreIntoPhone} onBack={() => setScreen("start")} />;
  }
  if (screen === "server-setup") {
    return <ServerSetup onBack={() => setScreen("start")} onGuide={() => { setReturnTo("server-setup"); setScreen("guide"); }}
      onConnected={(url) => { clearConnection(); choose({ mode: "server", url }); }} />;
  }
  if (screen === "locked") {
    return <LockScreen label={lock.label} onUnlock={async () => { if (await unlock()) setScreen("ready"); }} />;
  }
  // "ready" before routing cannot happen (routing is installed above); show
  // nothing rather than an unrouted budget.
  return <div style={page} />;
}
