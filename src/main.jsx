import React, { useState, useEffect, useRef, useCallback } from "react";
import { createRoot } from "react-dom/client";
import BudgetApp from "./BudgetApp.jsx";
import { exportToXlsx, importFromXlsx } from "./xlsx-helpers.js";
import { MONEY_SCALE } from "../money-schema.js";
import "./styles/global.css";

function getToken() {
  return localStorage.getItem("byb_token") || "";
}

const SAVE_DEBOUNCE_MS = 600;
const SAVE_RETRY_DELAYS_MS = process.env.NODE_ENV === "test" ? [50, 100] : [1000, 3000];

function SkeletonScreen() {
  return (
    <div className="byb-skeleton-screen">
      <div className="byb-skeleton-sidebar">
        <div className="byb-skeleton byb-skeleton-logo" />
        {[...Array(5)].map((_, i) => <div key={i} className="byb-skeleton byb-skeleton-nav" />)}
      </div>
      <div className="byb-skeleton-main">
        <div className="byb-skeleton byb-skeleton-header" />
        <div className="byb-skeleton byb-skeleton-kpi" />
        {[...Array(6)].map((_, i) => <div key={i} className="byb-skeleton byb-skeleton-row" />)}
      </div>
    </div>
  );
}

export function Root() {
  const [initialData, setInitialData] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailure, setLoadFailure] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [saveConflict, setSaveConflict] = useState(false);
  const [saveFailure, setSaveFailure] = useState(null);
  const [discardingConflict, setDiscardingConflict] = useState(false);
  const saveFailureRef = useRef(null);
  useEffect(() => { saveFailureRef.current = saveFailure; }, [saveFailure]);

  // Optimistic-concurrency version of the data we last loaded/saved.
  const versionRef = useRef(0);
  // Debounced, serial save machinery. `latestDraftRef` is deliberately kept
  // separate from the payload currently in flight: an edit made while a POST
  // is waiting must survive if that POST loses an optimistic-concurrency race.
  const pendingRef = useRef(null);
  const latestDraftRef = useRef(null);
  const timerRef = useRef(null);
  const saveInFlightRef = useRef(false);
  const conflictRef = useRef(false);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef(null);

  const loadData = useCallback(async (preserveOnFailure = false) => {
    const token = getToken();
    if (!preserveOnFailure) setLoadFailure(false);
    try {
      const res = await fetch("/api/data", {
        headers: {
          "X-BYB-Money-Scale": String(MONEY_SCALE),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.status === 401 || res.status === 403) {
        // 403 is an account still on a temporary password: sign-in will walk
        // the user through choosing their own before anything loads.
        // Session expired — clear auth state only. The welcome flag is
        // deliberately NOT cleared (it lives on the user record server-side
        // now; the localStorage copy is just a fallback for offline starts).
        localStorage.removeItem("byb_token");
        localStorage.removeItem("byb_user");
        setInitialData(null);
        setLoadFailure(false);
      } else if (res.ok) {
        const data = await res.json();
        versionRef.current = typeof data.dataVersion === "number" ? data.dataVersion : 0;
        setInitialData(data);
        setLoadFailure(false);
      } else {
        if (preserveOnFailure) return false;
        setInitialData(null);
        setLoadFailure(true);
      }
    } catch {
      console.warn("Could not reach API — budget editing remains locked until a real document loads.");
      if (preserveOnFailure) return false;
      setInitialData(null);
      setLoadFailure(true);
    }
    setLoaded(true);
    setReloadKey((k) => k + 1);
    return true;
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const flushSave = useCallback(async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    // A second debounce can fire while the first POST is still waiting. Leave
    // its payload queued; the first request's `finally` block will send it with
    // the newly returned version. Once a real conflict exists, only the user's
    // explicit discard-and-reload action may replace what is on screen.
    if (saveInFlightRef.current || conflictRef.current) return;
    const data = pendingRef.current;
    if (!data) return;
    pendingRef.current = null;
    saveInFlightRef.current = true;
    let continueQueue = false;
    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-BYB-Money-Scale": String(MONEY_SCALE),
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ ...data, dataVersion: versionRef.current }),
      });
      if (res.status === 409) {
        // Never reload or retry a stale whole-household snapshot here. Reloading
        // discards this person's local edit; retrying after a GET overwrites the
        // other person's winning edit. Keep the newest local draft rendered and
        // require a clearly labelled, explicit discard instead.
        pendingRef.current = latestDraftRef.current;
        conflictRef.current = true;
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
        setSaveFailure(null);
        setSaveConflict(true);
        console.warn("Save conflict — local changes remain on screen and are not saved.");
        return;
      }
      if (res.ok) {
        const body = await res.json();
        if (typeof body.dataVersion === "number") versionRef.current = body.dataVersion;
        if (latestDraftRef.current === data) latestDraftRef.current = null;
        retryCountRef.current = 0;
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
        setSaveFailure(null);
        continueQueue = !!pendingRef.current;
      } else if (res.status === 401 || res.status === 403) {
        // Signed out while the app was open (F-05). Retrying cannot work and
        // "could not reach the server" is untrue. Keep the draft, ask for the
        // password, and send it once they are back in.
        pendingRef.current = latestDraftRef.current || data;
        setSaveFailure({ kind: "signedOut" });
      } else if (res.status === 400 || res.status === 413) {
        // The server read the save and refused it. Say what it said; a retry
        // would only be refused again.
        pendingRef.current = latestDraftRef.current || data;
        let message = "";
        try { message = (await res.json()).error || ""; } catch { /* no body */ }
        setSaveFailure({ kind: "rejected", message: message || (res.status === 413 ? "This budget is too large to save." : "The server refused this change.") });
      } else if (res.status === 429) {
        // Too many requests: wait as long as the server says, then try again.
        pendingRef.current = latestDraftRef.current || data;
        const reset = Number(res.headers?.get?.("RateLimit-Reset")) || 10;
        setSaveFailure({ kind: "busy", retrying: true });
        retryTimerRef.current = setTimeout(flushSave, Math.min(reset, 120) * 1000);
      } else {
        pendingRef.current = latestDraftRef.current || data;
        const retryIndex = retryCountRef.current;
        if (retryIndex < SAVE_RETRY_DELAYS_MS.length) {
          retryCountRef.current = retryIndex + 1;
          setSaveFailure({ retrying: true, attempt: retryIndex + 1, status: res.status });
          retryTimerRef.current = setTimeout(flushSave, SAVE_RETRY_DELAYS_MS[retryIndex]);
        } else {
          setSaveFailure({ retrying: false, status: res.status });
        }
        console.warn(`Save failed with status ${res.status}.`);
      }
    } catch {
      pendingRef.current = latestDraftRef.current || data;
      const retryIndex = retryCountRef.current;
      if (retryIndex < SAVE_RETRY_DELAYS_MS.length) {
        retryCountRef.current = retryIndex + 1;
        setSaveFailure({ retrying: true, attempt: retryIndex + 1, status: null });
        retryTimerRef.current = setTimeout(flushSave, SAVE_RETRY_DELAYS_MS[retryIndex]);
      } else {
        setSaveFailure({ retrying: false, status: null });
      }
      console.warn("Save failed — the server could not be reached.");
    } finally {
      saveInFlightRef.current = false;
      if (continueQueue && !conflictRef.current && pendingRef.current) {
        timerRef.current = setTimeout(flushSave, 0);
      }
    }
  }, []);

  // Debounce saves so rapid successive edits coalesce into one request.
  const onSave = useCallback((data) => {
    latestDraftRef.current = data;
    pendingRef.current = data;
    if (conflictRef.current) return;
    retryCountRef.current = 0;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    setSaveFailure(null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
  }, [flushSave]);

  const resetSaveState = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    latestDraftRef.current = null;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    retryCountRef.current = 0;
    conflictRef.current = false;
    setSaveConflict(false);
    setSaveFailure(null);
  }, []);

  const retrySaveNow = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    retryCountRef.current = 0;
    setSaveFailure({ retrying: true, attempt: 0, status: saveFailure?.status ?? null });
    flushSave();
  }, [flushSave, saveFailure]);

  const discardAndReload = useCallback(async () => {
    setDiscardingConflict(true);
    const reloaded = await loadData(true);
    if (reloaded) resetSaveState();
    setDiscardingConflict(false);
  }, [loadData, resetSaveState]);

  // BudgetApp only requests a reload after an explicit login or logout. Those
  // actions intentionally start a fresh authenticated view, so a successful
  // reload also clears any save state left by the previous session.
  const reloadForAuth = useCallback(async () => {
    const reloaded = await loadData();
    if (reloaded) resetSaveState();
  }, [loadData, resetSaveState]);

  // Wait for every pending change to reach the server, for sign-out (F-20).
  // Resolves true when nothing is left unsaved.
  const flushPending = useCallback(async () => {
    for (let i = 0; i < 20; i++) {
      if (!pendingRef.current && !saveInFlightRef.current) return true;
      if (conflictRef.current) return false;
      if (!saveInFlightRef.current) await flushSave();
      else await new Promise((r) => setTimeout(r, 150));
      if (saveFailureRef.current && !saveFailureRef.current.retrying) return false;
    }
    return !pendingRef.current && !saveInFlightRef.current;
  }, [flushSave]);

  // Keep a phone that stays open for days in step with the household (F-04).
  // When the app comes back into view, regains focus or comes back online, and
  // once a minute while visible, ask the server for its version. If someone
  // else has saved since, and this device has nothing waiting to be saved,
  // load the latest quietly; where the user was is kept (see BudgetApp's
  // remembered view). With an unsaved change, nothing is reloaded: the save
  // itself will meet the 409 and say so.
  const checkForNewer = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const token = getToken();
    if (!token || pendingRef.current || saveInFlightRef.current || conflictRef.current || timerRef.current) return;
    try {
      const res = await fetch("/api/data/version", { headers: { Authorization: `Bearer ${token}` } });
      if (!res || !res.ok) return;
      const { dataVersion } = await res.json();
      if (typeof dataVersion === "number" && dataVersion > versionRef.current
        && !pendingRef.current && !saveInFlightRef.current && !timerRef.current) {
        await loadData(true);
      }
    } catch { /* offline: try again next time */ }
  }, [loadData]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") checkForNewer(); };
    window.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", checkForNewer);
    window.addEventListener("online", checkForNewer);
    const interval = setInterval(checkForNewer, 60_000);
    return () => {
      window.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", checkForNewer);
      window.removeEventListener("online", checkForNewer);
      clearInterval(interval);
    };
  }, [checkForNewer]);

  // Signed out mid-edit: sign back in as the same person, then send the draft.
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthError, setReauthError] = useState("");
  const signBackIn = useCallback(async (e) => {
    e.preventDefault();
    setReauthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: localStorage.getItem("byb_user"), password: reauthPassword }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.token) { setReauthError(body.error || "That password didn't work."); return; }
      if (body.mustChangePassword) { setReauthError("Your password was reset. Reload the app to choose a new one."); return; }
      localStorage.setItem("byb_token", body.token);
      setReauthPassword("");
      setSaveFailure(null);
      retryCountRef.current = 0;
      flushSave();
    } catch {
      setReauthError("Can't reach BYB! right now. Check your connection and try again.");
    }
  }, [reauthPassword, flushSave]);

  // Flush pending saves when the tab is hidden or closed.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flushSave(); };
    window.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushSave);
    return () => {
      window.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushSave);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [flushSave]);

  if (!loaded) return <SkeletonScreen />;

  // Never turn an unavailable or failed API response into an editable default
  // household. A version-zero default draft could otherwise overwrite a real
  // version-zero budget when connectivity returns.
  if (loadFailure) {
    return (
      <main role="alert" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box", background: "var(--byb-surface-alt)", color: "var(--byb-text)", fontFamily: "var(--byb-font)" }}>
        <div style={{ width: "100%", maxWidth: 440, padding: 28, borderRadius: 14, background: "var(--byb-surface)", border: "1px solid var(--byb-border)", boxShadow: "var(--byb-elev-3)", textAlign: "center" }}>
          <strong style={{ display: "block", fontSize: 18, marginBottom: 8 }}>Could not load budget</strong>
          <span style={{ display: "block", fontSize: 15, lineHeight: 1.6, color: "var(--byb-text-muted)", marginBottom: 18 }}>We couldn't load your budget. Nothing has been lost. Check your connection and try again.</span>
          <button type="button" onClick={() => { setLoaded(false); loadData(); }} style={{ padding: "12px 20px", minHeight: 44, border: 0, borderRadius: 8, background: "var(--byb-primary-strong)", color: "var(--byb-on-primary)", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>Try again</button>
        </div>
      </main>
    );
  }

  return (
    <>
      {saveConflict && (
        <div className="byb-save-conflict" role="alert" aria-live="assertive">
          <div>
            <strong>Changes not saved</strong>
            <span>Another person saved changes. Your changes are still on screen but have not been saved.</span>
          </div>
          <button type="button" onClick={discardAndReload} disabled={discardingConflict}>
            {discardingConflict ? "Loading latest…" : "Discard mine, load latest"}
          </button>
        </div>
      )}
      {!saveConflict && saveFailure?.kind === "signedOut" && (
        <form className="byb-save-conflict" role="alert" aria-live="assertive" data-testid="save-failure" onSubmit={signBackIn}>
          <div>
            <strong>You've been signed out</strong>
            <span>Your change is still on screen. Enter your password to save it.</span>
            {reauthError && <span style={{ fontWeight: 600 }}>{reauthError}</span>}
          </div>
          <input type="password" value={reauthPassword} onChange={(e) => setReauthPassword(e.target.value)} placeholder="Password" aria-label="Password" autoComplete="current-password" style={{ minHeight: 44, padding: "8px 12px", borderRadius: 6, border: "1px solid var(--byb-border-strong)", fontSize: 16, background: "var(--byb-surface)", color: "var(--byb-text)" }} />
          <button type="submit">Sign in and save</button>
        </form>
      )}
      {!saveConflict && saveFailure && saveFailure.kind !== "signedOut" && (
        <div className="byb-save-conflict" role="alert" aria-live="assertive" data-testid="save-failure">
          <div>
            <strong>Changes not saved</strong>
            <span>
              {saveFailure.kind === "rejected"
                ? `${saveFailure.message} Your changes are still on screen.`
                : saveFailure.kind === "busy"
                  ? "BYB! is busy. Your changes are still on screen and will be saved shortly."
                  : saveFailure.retrying
                    ? `BYB! could not reach the server. Your changes are still on screen and will retry${saveFailure.attempt ? ` (${saveFailure.attempt} of ${SAVE_RETRY_DELAYS_MS.length})` : " now"}.`
                    : "BYB! could not save after two retries. Your changes are still on screen."}
            </span>
          </div>
          <button type="button" onClick={retrySaveNow}>Retry save now</button>
        </div>
      )}
      <BudgetApp
        key={reloadKey}
        initialData={initialData}
        onSave={onSave}
        onExport={(payload) => exportToXlsx(payload)}
        onImport={(file, context) => importFromXlsx(file, context)}
        onReload={reloadForAuth}
        onFlushPending={flushPending}
        onCheckForNewer={checkForNewer}
      />
    </>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <Root />
    </React.StrictMode>
  );
}

// PWA — register the service worker for production builds only (Vite dev
// server and the SW cache don't mix well during development). The iPhone app
// (src/app/) ships its files inside the app and has no service worker.
const IS_PHONE_APP = typeof __BYB_APP__ !== "undefined" && __BYB_APP__;
if (!IS_PHONE_APP && "serviceWorker" in navigator && process.env.NODE_ENV === "production") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
