import React, { useState, useEffect } from "react";
import { DEFAULT_USERS } from "../lib/constants.js";
import { CURRENCIES } from "../lib/utils.js";
import { useIsMobile } from "../hooks/useIsMobile.js";
import { useAppContext } from "../app/appContext.js";

// bcrypt reads only the first 72 bytes of a password, so the server refuses
// longer ones. Counted in bytes, not characters: an emoji is four.
const MAX_PASSWORD_BYTES = 72;
const MIN_PASSWORD_LENGTH = 8;
const byteLength = (s) => new TextEncoder().encode(s).length;

const CANT_REACH = "Can't reach BYB! right now. Check your connection and try again.";

// The browser's own zone is the best first guess for a new household; the
// owner sees it and can change it before anything is saved (F-06).
const browserTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Australia/Melbourne"; } catch { return "Australia/Melbourne"; }
};
const allTimeZones = () => {
  try { return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []; } catch { return []; }
};

// A password problem the user can fix, or null. Used for every new password:
// first-run setup and the forced change after a temporary one.
function newPasswordProblem(password, confirm) {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (byteLength(password) > MAX_PASSWORD_BYTES) return "That password is too long. Use 72 characters or fewer.";
  if (password !== confirm) return "The two passwords don't match.";
  return null;
}

const label = { fontSize: "var(--byb-text-sm)", fontWeight: 700, color: "var(--byb-text-muted)", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8, display: "block" };
const input = { width: "100%", padding: "13px 14px", borderRadius: 8, border: "1px solid var(--byb-border-strong)", fontSize: 16, boxSizing: "border-box", outline: "none", color: "var(--byb-text)", background: "var(--byb-surface)", minHeight: 44 };

function PasswordField({ id, value, onChange, placeholder, autoFocus, autoComplete }) {
  const [shown, setShown] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <input
        id={id}
        type={shown ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        style={{ ...input, paddingRight: 72 }}
        data-testid={id}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        style={{ position: "absolute", right: 4, top: 4, bottom: 4, minWidth: 60, border: "none", background: "transparent", color: "var(--byb-text-muted)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </div>
  );
}

export function LoginPage({ onLogin }) {
  const [loginUsers, setLoginUsers] = useState(DEFAULT_USERS);
  const [selectedUserId, setSelectedUserId] = useState(DEFAULT_USERS[0].id);
  // "login" | "setup" (brand-new household) | "change" (signed in with a temporary password)
  const [mode, setMode] = useState("login");
  const [setupOwner, setSetupOwner] = useState(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [currency, setCurrency] = useState("AUD");
  const [timeZone, setTimeZone] = useState(browserTimeZone);
  const [pending, setPending] = useState(null); // { userId, token, tempPassword } while a change is forced
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const isMobile = useIsMobile();
  // In the iPhone app, which server this is and a way to pick another.
  const app = useAppContext();

  // Users for the picker, and whether this is a brand-new household.
  useEffect(() => {
    fetch("/api/users")
      .then((r) => r.json())
      .then((data) => {
        if (data.users?.length) {
          setLoginUsers(data.users);
          if (!data.users.find((u) => u.id === selectedUserId)) setSelectedUserId(data.users[0].id);
        }
      })
      .catch(() => {});
    fetch("/api/setup-status")
      .then((r) => (r && r.ok ? r.json() : null))
      .then((data) => {
        if (data?.needsSetup) {
          setSetupOwner(data.owner || null);
          if (data.owner?.id) setSelectedUserId(data.owner.id);
          setMode("setup");
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedUser = loginUsers.find((u) => u.id === selectedUserId);

  const post = async (url, body, token) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    return { res, data };
  };

  // Passwords are sent exactly as typed. Trimming here while the server did
  // not meant a password ending in a space could be set but never used (F-11).
  const signIn = async (e) => {
    e.preventDefault();
    if (!password) return;
    setError("");
    setLoading(true);
    try {
      const { res, data } = await post("/api/auth/login", { userId: selectedUserId, password });
      if (res.status === 409 && data.needsSetup) {
        setMode("setup");
        setConfirm("");
      } else if (data.temporaryPasswordExpired) {
        setError("That temporary password has expired. Ask the household's owner or an admin to reset it in Settings.");
      } else if (res.status === 429 && Number.isFinite(data.retryAfter)) {
        const secs = Math.max(1, Math.ceil(data.retryAfter));
        setError(`Too many wrong passwords. Try again in ${secs < 90 ? `${secs} seconds` : `${Math.ceil(secs / 60)} minutes`}.`);
      } else if (!res.ok) {
        setError(data.error || "Sign-in failed");
      } else if (data.mustChangePassword) {
        setPending({ userId: data.userId, token: data.token, tempPassword: password });
        setPassword("");
        setConfirm("");
        setMode("change");
      } else {
        onLogin(data.userId, data.token);
      }
    } catch {
      setError(CANT_REACH);
    }
    setLoading(false);
  };

  const finishSetup = async (e) => {
    e.preventDefault();
    const problem = newPasswordProblem(password, confirm);
    if (problem) { setError(problem); return; }
    setError("");
    setLoading(true);
    try {
      const chosen = CURRENCIES.find((c) => c.code === currency) || CURRENCIES[0];
      const { res, data } = await post("/api/auth/setup", {
        userId: setupOwner?.id || selectedUserId,
        password,
        ...(ownerName.trim() ? { name: ownerName.trim() } : {}),
        currency: chosen.code,
        locale: chosen.locale,
        timeZone,
      });
      if (!res.ok) setError(data.error || "Setup failed");
      else onLogin(data.userId, data.token);
    } catch {
      setError(CANT_REACH);
    }
    setLoading(false);
  };

  const finishChange = async (e) => {
    e.preventDefault();
    const problem = newPasswordProblem(password, confirm);
    if (problem) { setError(problem); return; }
    setError("");
    setLoading(true);
    try {
      const { res, data } = await post("/api/auth/set-password", { currentPassword: pending.tempPassword, newPassword: password }, pending.token);
      if (!res.ok) setError(data.error || "Could not change the password");
      else onLogin(pending.userId, pending.token);
    } catch {
      setError(CANT_REACH);
    }
    setLoading(false);
  };

  const card = { background: "var(--byb-surface)", borderRadius: 16, padding: isMobile ? 24 : 36, boxShadow: "var(--byb-elev-3, 0 6px 32px rgba(0,0,0,0.09))", border: "1px solid var(--byb-border)" };
  const submitStyle = { width: "100%", padding: 15, minHeight: 48, borderRadius: 10, border: "none", background: "var(--byb-primary-strong)", color: "var(--byb-on-primary)", fontSize: 16, fontWeight: 700, cursor: loading ? "default" : "pointer", opacity: loading ? 0.75 : 1 };
  const errorBox = error && (
    <div role="alert" className="byb-panel" style={{ background: "var(--byb-over-soft)", border: "1px solid var(--byb-over)", borderRadius: 8, padding: "11px 14px", fontSize: 14, color: "var(--byb-text)", marginBottom: 18 }}>{error}</div>
  );
  const zones = allTimeZones();

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--byb-surface-alt)", fontFamily: "var(--byb-font)", padding: 16, boxSizing: "border-box", color: "var(--byb-text)" }}>
      <div className="byb-view" style={{ width: "100%", maxWidth: 440 }}>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <img src="/logo.png" alt="BYB!" style={{ width: 96, height: 96, borderRadius: "50%", background: "#FFF", objectFit: "contain", marginBottom: 16, filter: "drop-shadow(0 3px 12px rgba(0,0,0,0.13))" }} onError={(e) => { e.target.style.display = "none"; }} />
          <div style={{ fontSize: 28, fontWeight: 800, color: "var(--byb-primary-text)", letterSpacing: -0.5, lineHeight: 1.1 }}>BYB!</div>
          <div style={{ color: "var(--byb-text-muted)", fontSize: 14, marginTop: 5 }}>Ban' Yuh Belly Budgeting</div>
        </div>

        {mode === "setup" && (
          <form onSubmit={finishSetup} style={card} data-testid="setup-form">
            <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 6 }}>Set up your household</div>
            <div style={{ fontSize: 14, color: "var(--byb-text-muted)", marginBottom: 22 }}>You're the owner. You can add the rest of the household afterwards in Settings.</div>

            <label style={label} htmlFor="setup-name">Your name</label>
            <input id="setup-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder={setupOwner?.name || "e.g. Alex"} maxLength={40} style={{ ...input, marginBottom: 18 }} autoComplete="name" />

            <label style={label} htmlFor="setup-password">Choose a password</label>
            <PasswordField id="setup-password" value={password} onChange={setPassword} placeholder="At least 8 characters" autoFocus autoComplete="new-password" />
            <div style={{ height: 12 }} />
            <label style={label} htmlFor="setup-confirm">Type it again</label>
            <PasswordField id="setup-confirm" value={confirm} onChange={setConfirm} placeholder="Same password again" autoComplete="new-password" />

            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12, marginTop: 18, marginBottom: 6 }}>
              <div>
                <label style={label} htmlFor="setup-currency">Currency</label>
                <select id="setup-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} style={input} data-testid="setup-currency">
                  {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </div>
              <div>
                <label style={label} htmlFor="setup-tz">Time zone</label>
                {zones.length ? (
                  <select id="setup-tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} style={input}>
                    {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                  </select>
                ) : (
                  <input id="setup-tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} style={input} />
                )}
              </div>
            </div>
            <div style={{ fontSize: 13, color: "var(--byb-text-muted)", marginBottom: 20 }}>The time zone decides which day and month your spending lands in. Changing currency later changes the symbol only; it does not convert amounts.</div>

            {errorBox}
            <button type="submit" disabled={loading} style={submitStyle}>{loading ? "Setting up…" : "Create my household"}</button>
          </form>
        )}

        {mode === "change" && (
          <form onSubmit={finishChange} style={card} data-testid="change-password-form">
            <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 6 }}>Choose your own password</div>
            <div style={{ fontSize: 14, color: "var(--byb-text-muted)", marginBottom: 22 }}>You signed in with a temporary password. Pick one only you know to carry on.</div>
            <label style={label} htmlFor="new-password">New password</label>
            <PasswordField id="new-password" value={password} onChange={setPassword} placeholder="At least 8 characters" autoFocus autoComplete="new-password" />
            <div style={{ height: 12 }} />
            <label style={label} htmlFor="new-confirm">Type it again</label>
            <PasswordField id="new-confirm" value={confirm} onChange={setConfirm} placeholder="Same password again" autoComplete="new-password" />
            <div style={{ height: 20 }} />
            {errorBox}
            <button type="submit" disabled={loading} style={submitStyle}>{loading ? "Saving…" : "Save password"}</button>
          </form>
        )}

        {mode === "login" && (
          <form onSubmit={signIn} style={card}>
            <div style={{ marginBottom: 24 }}>
              <div style={label}>Who's signing in?</div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {loginUsers.map((u) => (
                  <button key={u.id} type="button" onClick={() => setSelectedUserId(u.id)} aria-pressed={u.id === selectedUserId}
                    style={{ flex: 1, minWidth: 96, padding: "16px 8px", borderRadius: 12, border: `2px solid ${u.id === selectedUserId ? "var(--byb-primary-strong)" : "var(--byb-border)"}`, background: u.id === selectedUserId ? "var(--byb-primary-tint)" : "var(--byb-surface)", color: "var(--byb-text)", fontWeight: u.id === selectedUserId ? 700 : 500, cursor: "pointer", fontSize: 15, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, transition: "border-color .15s, background .15s" }}>
                    <span style={{ width: 44, height: 44, borderRadius: "50%", background: u.colour, color: "#FFF", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700 }}>{u.name[0]}</span>
                    <span>{u.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={label} htmlFor="login-password">Password</label>
              <PasswordField id="login-password" value={password} onChange={setPassword} placeholder="Enter your password" autoFocus autoComplete="current-password" />
              <div style={{ fontSize: 13, color: "var(--byb-text-muted)", marginTop: 8 }}>New to this household? Use the temporary password you were given.</div>
            </div>

            {errorBox}
            <button type="submit" disabled={loading} style={submitStyle}>
              {loading ? "Signing in…" : `Sign in as ${selectedUser?.name || ""}`}
            </button>
          </form>
        )}

        {app?.connection?.mode === "server" && (
          <div data-testid="login-server" style={{ textAlign: "center", fontSize: 13, color: "var(--byb-text-muted)", marginTop: 18, lineHeight: 1.6 }}>
            Connected to <span style={{ wordBreak: "break-all" }}>{app.connection.url}</span>
            <br />
            <button type="button" data-testid="login-change-server" onClick={app.changeConnection}
              style={{ border: "none", background: "transparent", color: "var(--byb-primary-text)", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "10px 12px", minHeight: 44, textDecoration: "underline" }}>
              Change server
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
