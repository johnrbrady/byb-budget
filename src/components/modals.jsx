import React, { useEffect, useState, useRef } from "react";
import { PALETTE } from "../lib/constants.js";
import { IconMoon, IconSun, IconClose } from "./Icons.jsx";
import { askConfirm } from "./ConfirmDialog.jsx";
import { CURRENCIES, householdSettings } from "../lib/utils.js";
import { useAppContext } from "../app/appContext.js";
import { AppSettingsSection } from "../app/AppSettingsSection.jsx";

// Shown in Settings so anyone reporting a problem can say exactly which build
// they are on (F-08). Both come from vite.config.js; tests have neither.
const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";
const GIT_COMMIT = typeof __GIT_COMMIT__ !== "undefined" ? __GIT_COMMIT__ : "";
const BUILD_TIME = typeof __BUILD_TIME__ !== "undefined" ? __BUILD_TIME__ : "";

const allTimeZones = () => {
  try { return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []; } catch { return []; }
};

// A temporary password, with a Copy button and (on a phone) Share, so it can
// go straight into a message instead of being retyped (F-09).
function TemporaryPassword({ credential, styles }) {
  const [copied, setCopied] = useState("");
  const text = `Your BYB! sign-in for ${credential.name}: temporary password ${credential.password}. You'll choose your own when you first sign in. It stops working after 7 days.`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(credential.password); setCopied("Copied"); }
    catch { setCopied("Couldn't copy — press and hold the password to select it"); }
  };
  const share = async () => {
    try { await navigator.share({ title: "BYB! temporary password", text }); } catch { /* cancelled */ }
  };
  return (
    <div data-testid="temporary-password" style={{ marginTop: 10, padding: 12, borderRadius: 8, background: "var(--byb-surface-sunken)", border: `1px solid ${styles.border}` }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: styles.textMuted, marginBottom: 6 }}>Temporary password for {credential.name}</div>
      <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", fontSize: 18, letterSpacing: 1, overflowWrap: "anywhere", userSelect: "all" }}>{credential.password}</div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <button type="button" style={{ ...styles.button, minHeight: 44 }} onClick={copy}>Copy</button>
        {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
          <button type="button" style={{ ...styles.buttonGhost, minHeight: 44 }} onClick={share}>Share…</button>
        )}
        <span role="status" style={copied ? { alignSelf: "center", fontSize: 13, color: styles.textMuted } : undefined}>{copied}</span>
      </div>
      <div style={{ fontSize: 13, color: styles.textMuted, marginTop: 8 }}>
        It is shown only once. {credential.name} will choose their own password when they first sign in. It stops working after 7 days.
      </div>
    </div>
  );
}

export function WelcomeModal({ onClose, styles }) {
  const mobile = styles.isMobile;
  const p = { marginBottom: 14, lineHeight: 1.8 };
  return (
    <div className="byb-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 300, display: "flex", alignItems: mobile ? "flex-end" : "center", justifyContent: "center", padding: mobile ? 0 : 16 }}>
      <div className={mobile ? "byb-sheet" : "byb-modal"} style={{ background: styles.surface, borderRadius: mobile ? "16px 16px 0 0" : 16, width: "100%", maxWidth: 560, maxHeight: mobile ? "93vh" : "90vh", overflow: "auto", padding: mobile ? "24px 18px 36px" : 40, boxSizing: "border-box", boxShadow: "0 8px 48px rgba(0,0,0,0.25)" }}>

        {/* Logo / brand */}
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <img src="/logo.png" alt="BYB!" style={{ width: 84, height: 84, borderRadius: "50%", background: "#FFF", objectFit: "contain", filter: "drop-shadow(0 3px 12px rgba(0,0,0,0.13))" }} onError={(e) => { e.target.style.display = "none"; }} />
          <div style={{ marginTop: 14, fontSize: 28, fontWeight: 800, color: "var(--byb-primary-text)", letterSpacing: -0.5 }}>BYB!</div>
          <div style={{ color: styles.textMuted, fontSize: 14, marginTop: 4 }}>Ban' Yuh Belly Budgeting</div>
        </div>

        {/* Disclaimer */}
        <div style={{ background: "var(--byb-surface-sunken)", border: `1px solid ${styles.border}`, borderRadius: 8, padding: "12px 16px", marginBottom: 22, fontSize: 12, color: styles.textMuted, lineHeight: 1.7 }}>
          <strong style={{ fontSize: 12, color: styles.text }}>Disclaimer</strong><br />
          BYB! is a personal budgeting tool provided as-is for informational purposes only. It is not financial advice, and nothing in this app should be construed as professional financial, legal, or investment guidance. The creators and contributors of BYB! accept no responsibility or liability for any financial decisions, losses, or outcomes arising from your use of this app. Always consult a qualified financial advisor for personalised advice.
        </div>

        {/* Welcome message */}
        <div style={{ fontSize: 14.5, color: styles.text }}>
          <p style={{ ...p, fontStyle: "italic", color: "var(--byb-text)", fontWeight: 600, fontSize: 15 }}>"Ban' yuh belly"</p>
          <p style={p}>It is a Caribbean saying, and if you grew up in Trinidad, Tobago, Guyana, or Grenada, you know exactly what it means. It means brace yourself, tighten up, and prepare for hard times ahead. It is the kind of thing your grandmother would tell you when money was scarce and sacrifice was necessary.</p>
          <p style={p}>But we built this app so that you never have to hear those words again. When you know where every dollar is going, hard times stop catching you off guard. You stop surviving and you start building. Real wealth. Real peace of mind. Month by month.</p>
          <p style={{ ...p, marginBottom: 24 }}>This is a passion project, built with love for the people close to us. We hope it serves you well, and we hope it gives your family the same clarity and confidence it gave ours.</p>

          <hr style={{ border: "none", borderTop: `1px solid ${styles.border}`, marginBottom: 24 }} />

          <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 16, color: styles.text }}>Getting started</p>
          <ol style={{ paddingLeft: 22, margin: 0, display: "flex", flexDirection: "column", gap: 14, fontSize: 14, lineHeight: 1.75 }}>
            <li><strong>Fill your envelopes</strong> — Go to the Envelopes tab at the start of each month and hit Fill Envelopes. The very first time, you will be asked how you want to set things up. You can let the app fill everything automatically using sensible starting percentages, or you can go envelope by envelope and set the amounts yourself. If your total ever goes over your monthly income the app will warn you so you can adjust.</li>
            <li><strong>Log your money in</strong> — Use Add Income on Home whenever money lands. Pick the stream it came from (or create a new one on the spot), then choose whether it stays unallocated, fills your envelopes, or goes straight to specific ones.</li>
            <li><strong>Log your spending</strong> — Use Add Transaction on Home or in the Transactions tab to record expenses as they happen. Do not let them pile up at the end of the month.</li>
            <li><strong>Move money around</strong> — Life does not always follow a plan. Use the Transfer option in Add Transaction to shift money between envelopes when you need to without losing track of where it went.</li>
            <li><strong>Your Savings envelope</strong> — This one is special. It builds up over time, it sits at the bottom of every list, and you cannot delete it. Treat it like it is not yours to touch until you are ready.</li>
            <li><strong>Your Unallocated balance</strong> — This is money that has landed in your account but has not been assigned to an envelope yet. When you fill envelopes, money moves out of Unallocated into each one. If it is positive, find it a home. At the end of the month use Reconcile on Home: money left in everyday envelopes covers any that went over, then Unallocated covers what is still owed. Anything still owed carries into next month. You can undo it from Reports.</li>
            <li><strong>Track what you own</strong> — The Reports tab lets you add assets like your bank account balance, retirement savings, investment accounts, or property value. These are manual snapshots but they give you the full picture of where you stand financially, not just where your spending is going.</li>
            <li><strong>Know your numbers</strong> — The Reports tab gives you spending trends, category breakdowns, and charts. Check it at the end of each month. That five minutes will tell you everything you need to know.</li>
            <li><strong>Set up your bills</strong> — Add your regular payments in the Bills tab. When one is due, Home tells you and one tap posts it.</li>
          </ol>
        </div>

        <div style={{ position: "sticky", bottom: mobile ? -36 : -40, marginTop: 24, padding: "12px 0", background: styles.surface, borderTop: `1px solid ${styles.border}` }}>
          <button
            style={{ ...styles.button, width: "100%", padding: 16, fontSize: 15, fontWeight: 700, borderRadius: 10 }}
            onClick={onClose}
          >
            Agree and let's get started
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({ user, users, setUsers, authToken, isAdmin, theme, setTheme, activeUserId, onShowWelcome, onStartTour, onResetBalances, onLogout, onAccountDeleted, onFlushPending, onHouseholdChanged, onClose, styles }) {
  const startSettings = householdSettings();
  const [currency, setCurrency] = useState(startSettings.currency);
  const [timeZone, setTimeZone] = useState(startSettings.timeZone);
  const [householdMsg, setHouseholdMsg] = useState("");
  const [householdSaving, setHouseholdSaving] = useState(false);
  const [roleMsg, setRoleMsg] = useState("");
  const [nameVal, setNameVal] = useState(user?.name || "");
  const [nameLoading, setNameLoading] = useState(false);
  const [nameMsg, setNameMsg] = useState("");
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdMsg, setPwdMsg] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("member");
  const [newUserColour, setNewUserColour] = useState("#7FB069");
  const [addUserLoading, setAddUserLoading] = useState(false);
  const [addUserMsg, setAddUserMsg] = useState("");
  const [temporaryCredential, setTemporaryCredential] = useState(null);
  const [resettingId, setResettingId] = useState(null);
  // One reset at a time: a second press while one is under way would reset
  // the password again and replace the temporary password just shown.
  const resetBusy = useRef(false);
  const [apiKeyNotice, setApiKeyNotice] = useState(null);
  const [deletePwd, setDeletePwd] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState("");

  // A short integrations key still works (DEC-028); the owner is reminded here
  // to lengthen it when convenient. Anything unexpected just shows nothing.
  useEffect(() => {
    if (!isAdmin || !authToken) return undefined;
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/notices", { headers: { Authorization: `Bearer ${authToken}` } });
        const data = res && res.ok ? await res.json() : null;
        if (live && data?.apiKeyShort === true) setApiKeyNotice({ length: Number(data.recommendedApiKeyLength) || 24 });
      } catch { /* the reminder is optional */ }
    })();
    return () => { live = false; };
  }, [isAdmin, authToken]);

  const mobile = styles.isMobile;
  const dark = styles.dark;
  // In the iPhone app with the budget kept on the phone there is one person
  // and no sign-in, so passwords, other users and signing out do not apply.
  const app = useAppContext();
  const phoneMode = app?.connection?.mode === "phone";

  const saveName = async () => {
    if (!nameVal.trim()) return;
    setNameLoading(true);
    setNameMsg("");
    try {
      const res = await fetch("/api/auth/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ name: nameVal.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setUsers((prev) => prev.map((u) => u.id === activeUserId ? { ...u, name: nameVal.trim() } : u));
        setNameMsg("Name updated!");
      } else {
        setNameMsg(data.error || "Failed");
      }
    } catch { setNameMsg("Can't reach BYB! right now. Check your connection and try again."); }
    setNameLoading(false);
  };

  // Account deletion (App Store guideline 5.1.1(v)). For the owner it erases
  // the whole household on this server, so the question says exactly that.
  const isOwner = user?.role === "owner";
  const deleteAccount = async () => {
    if (deleting) return;
    if (!deletePwd) { setDeleteMsg("Enter your password to delete your account"); return; }
    const ok = await askConfirm({
      title: isOwner ? "Delete your account and this household's budget?" : "Delete your account?",
      message: isOwner
        ? "You own this BYB! server. Deleting your account erases its whole budget and every person's sign-in, and can't be undone. Save a backup first if you might want it."
        : "You'll be signed out and won't be able to sign in again. What you entered stays in the household's budget. This can't be undone.",
      confirmLabel: isOwner ? "Erase everything" : "Delete my account",
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    setDeleteMsg("");
    try {
      // Save any queued edit first: deletion signs this person out, and an
      // unsaved change would be lost even though the shared budget stays.
      if (onFlushPending && !(await onFlushPending())) {
        setDeleteMsg("Your latest change hasn't saved yet. Try again in a moment.");
        setDeleting(false);
        return;
      }
      const res = await fetch("/api/auth/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ password: deletePwd }),
      });
      if (res.status === 404) {
        setDeleteMsg("Your BYB! server needs updating before accounts can be deleted here. Ask whoever runs it to update BYB!.");
      } else {
        const data = await res.json().catch(() => ({}));
        if (res.ok) { setDeletePwd(""); onAccountDeleted?.(); return; }
        setDeleteMsg(data.error || "Your account couldn't be deleted. Try again.");
      }
    } catch { setDeleteMsg("Can't reach BYB! right now. Check your connection and try again."); }
    setDeleting(false);
  };

  const savePwd = async () => {
    if (!newPwd || newPwd.length < 8) { setPwdMsg("New password must be at least 8 characters"); return; }
    setPwdLoading(true);
    setPwdMsg("");
    try {
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ currentPassword: curPwd, newPassword: newPwd }),
      });
      const data = await res.json();
      if (res.ok) { setPwdMsg("Password changed!"); setCurPwd(""); setNewPwd(""); }
      else setPwdMsg(data.error || "Failed");
    } catch { setPwdMsg("Network error"); }
    setPwdLoading(false);
  };

  const addUser = async () => {
    if (!newUserName.trim()) return;
    setAddUserLoading(true);
    setAddUserMsg("");
    setTemporaryCredential(null);
    try {
      const res = await fetch("/api/admin/add-user", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ name: newUserName.trim(), role: newUserRole, colour: newUserColour }),
      });
      const data = await res.json();
      if (res.ok) {
        setUsers((prev) => [...prev, data.user]);
        setNewUserName("");
        setAddUserMsg(`${data.user.name} added! Give them the temporary password shown below.`);
        setTemporaryCredential({ name: data.user.name, password: data.temporaryPassword });
      } else {
        setAddUserMsg(data.error || "Failed");
      }
    } catch { setAddUserMsg("Can't reach BYB! right now. Check your connection and try again."); }
    setAddUserLoading(false);
  };

  const resetUserPassword = async (target) => {
    if (resetBusy.current) return;
    resetBusy.current = true;
    try {
      const confirmed = await askConfirm({
        title: `Reset ${target.name}'s password?`,
        message: "Their active sessions will be signed out. You will need to give them the new temporary password.",
        confirmLabel: "Reset password",
        danger: true,
      });
      if (!confirmed) return;
      setResettingId(target.id);
      setAddUserMsg("");
      setTemporaryCredential(null);
      try {
        const res = await fetch("/api/admin/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
          body: JSON.stringify({ targetUserId: target.id }),
        });
        const data = await res.json();
        if (res.ok) {
          setAddUserMsg(`${target.name}'s password was reset! Their active sessions were signed out.`);
          setTemporaryCredential({ name: target.name, password: data.temporaryPassword });
        } else {
          setAddUserMsg(data.error || "Failed");
        }
      } catch { setAddUserMsg("Can't reach BYB! right now. Check your connection and try again."); }
    } finally {
      resetBusy.current = false;
      setResettingId(null);
    }
  };

  const setUserRole = async (targetId, role) => {
    try {
      const res = await fetch("/api/admin/set-role", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ targetUserId: targetId, role }),
      });
      if (res.ok) { setUsers((prev) => prev.map((u) => u.id === targetId ? { ...u, role } : u)); setRoleMsg(""); }
      else {
        const data = await res.json().catch(() => ({}));
        setRoleMsg(data.error || "That change didn't go through. Try again.");
      }
    } catch { setRoleMsg("Can\'t reach BYB! right now. Check your connection and try again."); }
  };

  // Currency and time zone belong to the household (F-07). Anything not yet
  // saved goes first, so the reload that follows does not lose it.
  const saveHousehold = async () => {
    const chosen = CURRENCIES.find((c) => c.code === currency);
    setHouseholdSaving(true);
    setHouseholdMsg("");
    try {
      if (onFlushPending && !(await onFlushPending())) {
        setHouseholdMsg("Your latest change hasn't saved yet. Try again in a moment.");
        setHouseholdSaving(false);
        return;
      }
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ currency, locale: chosen?.locale, timeZone }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setHouseholdMsg("Saved!");
        onHouseholdChanged?.();
      } else {
        setHouseholdMsg(data.error || "That didn't save. Try again.");
      }
    } catch { setHouseholdMsg("Can\'t reach BYB! right now. Check your connection and try again."); }
    setHouseholdSaving(false);
  };
  const householdChanged = currency !== startSettings.currency || timeZone !== startSettings.timeZone;
  const zones = allTimeZones();

  const COLOUR_OPTIONS = ["#7FB069", "#5F8A4F", "#6B9559", "#A0B894", "#9CA3AF", "#C27B3F", "#5B8DB8", "#B87BA0"];
  const sectionTitle = { fontSize: 13, fontWeight: 700, color: styles.textMuted, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 10, marginTop: 22, paddingBottom: 4, borderBottom: `1px solid ${styles.border}` };
  const msgOk = (m) => m.includes("!");

  return (
    <div className="byb-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 200, display: "flex", alignItems: mobile ? "flex-end" : "center", justifyContent: "center", padding: mobile ? 0 : 16 }} onClick={onClose}>
      <div className={mobile ? "byb-sheet" : "byb-modal"} style={{ background: styles.surface, borderRadius: mobile ? "16px 16px 0 0" : 16, width: "100%", maxWidth: 480, maxHeight: mobile ? "92vh" : "88vh", overflow: "auto", padding: mobile ? "20px 16px 32px" : 28, boxSizing: "border-box", boxShadow: "0 8px 40px rgba(0,0,0,0.22)" }} onClick={(e) => e.stopPropagation()}>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Settings</div>
          <button style={{ ...styles.buttonGhost, padding: "6px 14px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 5 }} onClick={onClose}><IconClose size={14} /> Close</button>
        </div>
        <div data-testid="app-version" style={{ fontSize: 13, color: styles.textMuted, marginBottom: 10 }}>
          Version {APP_VERSION}{GIT_COMMIT ? ` (${GIT_COMMIT})` : ""}{BUILD_TIME ? ` · built ${new Date(BUILD_TIME).toLocaleDateString()}` : ""}
        </div>

        {/* About */}
        <div style={sectionTitle}>About BYB!</div>
        <button style={{ ...styles.buttonGhost, width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 8 }} onClick={onShowWelcome}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>View welcome message & getting started guide</span>
          <span style={{ display: "block", fontSize: 13, color: styles.textMuted, marginTop: 2 }}>Ban' Yuh Belly — the story behind the app</span>
        </button>
        {onStartTour && (
          <button data-testid="settings-tour" style={{ ...styles.buttonGhost, width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 8, marginTop: 8 }} onClick={onStartTour}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Take the tour</span>
            <span style={{ display: "block", fontSize: 13, color: styles.textMuted, marginTop: 2 }}>A guided look at each screen. Skip any part you already know.</span>
          </button>
        )}

        {/* Profile */}
        <div style={sectionTitle}>Your profile</div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div style={{ ...styles.avatarCircle(user || { colour: "#999", name: "?" }), width: 44, height: 44, fontSize: 18 }}>{user?.name?.[0] || "?"}</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{user?.name}</div>
            <div style={{ fontSize: 13, color: styles.textMuted }}>{user?.role === "owner" ? "Owner" : user?.role === "admin" ? "Admin" : "Member"}</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input aria-label="Display name" style={{ ...styles.input, flex: 1 }} value={nameVal} onChange={(e) => setNameVal(e.target.value)} placeholder="Display name" onKeyDown={(e) => { if (e.key === "Enter") saveName(); }} />
          <button style={{ ...styles.button, whiteSpace: "nowrap" }} onClick={saveName} disabled={nameLoading}>{nameLoading ? "…" : "Save name"}</button>
        </div>
        <div role="status" style={nameMsg ? { fontSize: 13, color: msgOk(nameMsg) ? "var(--byb-ok-text)" : "var(--byb-over-text)", marginTop: 5 } : undefined}>{nameMsg}</div>

        {/* Password */}
        {!phoneMode && (<>
        <div style={sectionTitle}>Change password</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input style={styles.input} type="password" autoComplete="current-password" aria-label="Current password" placeholder="Current password" value={curPwd} onChange={(e) => setCurPwd(e.target.value)} />
          <input style={styles.input} type="password" autoComplete="new-password" aria-label="New password" placeholder="New password (at least 8 characters)" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") savePwd(); }} />
          <button style={styles.button} onClick={savePwd} disabled={pwdLoading}>{pwdLoading ? "Saving…" : "Change password"}</button>
        </div>
        <div role="status" style={pwdMsg ? { fontSize: 13, color: msgOk(pwdMsg) ? "var(--byb-ok-text)" : "var(--byb-over-text)", marginTop: 5 } : undefined}>{pwdMsg}</div>
        </>)}

        {/* Appearance */}
        <div style={sectionTitle}>Appearance</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={{ ...(dark ? styles.button : styles.buttonGhost), flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }} onClick={() => setTheme("dark")}><IconMoon size={15} /> Dark</button>
          <button style={{ ...(!dark ? styles.button : styles.buttonGhost), flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }} onClick={() => setTheme("light")}><IconSun size={15} /> Light</button>
        </div>

        {/* The iPhone app's own settings (nothing on the web) */}
        <AppSettingsSection styles={styles} sectionTitle={sectionTitle} />

        {/* Household: currency and time zone (owner and admins) */}
        {isAdmin && (
          <>
            <div style={sectionTitle}>Household</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label} htmlFor="household-currency">Currency</label>
              <select id="household-currency" data-testid="household-currency" style={styles.input} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
              </select>
              <label style={styles.label} htmlFor="household-tz">Time zone</label>
              {zones.length ? (
                <select id="household-tz" style={styles.input} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
                  {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                </select>
              ) : (
                <input id="household-tz" style={styles.input} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
              )}
              <div style={{ fontSize: 13, color: styles.textMuted }}>
                Changes how amounts and dates are shown for everyone. Amounts already entered are not converted.
              </div>
              <button style={styles.button} onClick={saveHousehold} disabled={householdSaving || !householdChanged}>{householdSaving ? "Saving…" : "Save household settings"}</button>
            </div>
            <div role="status" style={householdMsg ? { fontSize: 13, color: msgOk(householdMsg) ? "var(--byb-ok-text)" : "var(--byb-over-text)", marginTop: 5 } : undefined}>{householdMsg}</div>
            {apiKeyNotice && !phoneMode && (
              <div data-testid="api-key-notice" style={{ fontSize: 13, marginTop: 10, padding: "10px 12px", borderRadius: 8, borderLeft: "4px solid var(--byb-warn)", background: "var(--byb-surface-sunken)", color: styles.text }}>
                <strong>Suggestion:</strong> your integrations key (<code>BYB_API_KEY</code>) is shorter than the recommended {apiKeyNotice.length} characters. It still works, but a longer one is harder to guess. Change it in your app's settings when convenient, then update anything that uses it, such as n8n.
              </div>
            )}
          </>
        )}

        {/* Admin: user management */}
        {isAdmin && !phoneMode && (
          <>
            <div style={sectionTitle}>User management</div>
            <div style={{ marginBottom: 16 }}>
              {users.map((u) => {
                const isAdminUser = u.role === "owner" || u.role === "admin";
                return (
                  <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${styles.border}` }}>
                    <div style={{ ...styles.avatarCircle(u), width: 32, height: 32, fontSize: 13 }}>{u.name[0]}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{u.name}{u.id === activeUserId ? " (you)" : ""}</div>
                      <div style={{ fontSize: 13, color: styles.textMuted }}>{u.role === "owner" ? "Owner" : isAdminUser ? "Admin" : "Member"}</div>
                    </div>
                    {u.id !== activeUserId && u.role !== "owner" && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <button style={{ ...styles.buttonGhost, fontSize: 13, padding: "8px 12px", minHeight: 44, whiteSpace: "nowrap" }} onClick={() => resetUserPassword(u)} aria-busy={resettingId === u.id ? "true" : undefined}>
                          {resettingId === u.id ? "Resetting…" : "Reset password"}
                        </button>
                        <button style={{ ...styles.buttonGhost, fontSize: 13, padding: "8px 12px", minHeight: 44, whiteSpace: "nowrap" }} onClick={() => setUserRole(u.id, isAdminUser ? "member" : "admin")}>
                          {isAdminUser ? "Remove admin" : "Make admin"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {roleMsg && <div role="alert" style={{ fontSize: 13, color: "var(--byb-over-text)", marginBottom: 10 }}>{roleMsg}</div>}
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10 }}>Add new user</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input aria-label="New user's name" style={styles.input} placeholder="Name" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} />
              <div>
                <div style={styles.label}>Colour</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {COLOUR_OPTIONS.map((c) => (
                    <button key={c} onClick={() => setNewUserColour(c)} style={{ width: 40, height: 40, borderRadius: "50%", background: c, border: `3px solid ${c === newUserColour ? styles.text : "transparent"}`, cursor: "pointer", padding: 0, flexShrink: 0 }} aria-label={`Colour ${c}`} aria-pressed={c === newUserColour} />
                  ))}
                </div>
              </div>
              <select aria-label="Role" style={styles.input} value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
              <button style={styles.button} onClick={addUser} disabled={addUserLoading || !newUserName.trim()}>{addUserLoading ? "Adding…" : "Add user"}</button>
            </div>
            <div role="status" style={addUserMsg ? { fontSize: 13, color: msgOk(addUserMsg) ? "var(--byb-ok-text)" : "var(--byb-over-text)", marginTop: 5 } : undefined}>{addUserMsg}</div>
            {temporaryCredential && <TemporaryPassword credential={temporaryCredential} styles={styles} />}
          </>
        )}

        {onLogout && !phoneMode && (
          <>
            <div style={sectionTitle}>Account</div>
            <button data-testid="settings-sign-out" style={{ ...styles.buttonGhost, width: "100%", padding: "12px 14px", minHeight: 44, fontWeight: 600 }} onClick={onLogout}>Sign out</button>
            <div style={{ fontWeight: 600, fontSize: 13, margin: "16px 0 6px" }}>Delete my account</div>
            <div style={{ fontSize: 13, color: styles.textMuted, marginBottom: 8 }}>
              {isOwner
                ? "You own this server. Deleting your account erases this household's budget and everyone's sign-in."
                : "Removes your sign-in from this household. The household's budget stays."}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input data-testid="delete-account-password" style={styles.input} type="password" autoComplete="current-password" aria-label="Your password, to delete your account" placeholder="Your password" value={deletePwd} onChange={(e) => setDeletePwd(e.target.value)} />
              <button data-testid="delete-account" style={{ ...styles.buttonDanger, width: "100%", padding: "12px 14px", minHeight: 44, fontSize: 13, fontWeight: 600 }} onClick={deleteAccount} disabled={deleting} aria-busy={deleting ? "true" : undefined}>
                {deleting ? "Deleting…" : "Delete my account"}
              </button>
            </div>
            {deleteMsg && <div role="alert" style={{ fontSize: 13, color: "var(--byb-over-text)", marginTop: 5 }}>{deleteMsg}</div>}
          </>
        )}

        {/* Danger zone */}
        <div style={{ ...sectionTitle, color: "var(--byb-over-text)", borderColor: "var(--byb-over-soft)" }}>Danger zone</div>
        <div style={{ fontSize: 13, color: styles.textMuted, marginBottom: 10 }}>
          Reset all envelope and unallocated balances to zero. Transactions and history are not affected.
        </div>
        {/* The confirmation lives in BudgetApp's resetAllBalances, not here.
            This modal has no access to the balances, so the question it used to
            ask could only ever be a generic one — the same words whether the
            household held nothing or held thousands. Asking where the ledger is
            lets the question state what is actually about to be destroyed.
            `onResetBalances` resolves false when the household declines, which
            is what keeps Settings open behind the dialog. */}
        <button
          style={{ ...styles.buttonDanger, width: "100%", padding: "12px 14px", fontSize: 13, fontWeight: 600 }}
          onClick={async () => { if (await onResetBalances()) onClose(); }}
        >
          Reset all balances to zero
        </button>
      </div>
    </div>
  );
}

export function NameSetupModal({ authToken, activeUserId, onComplete, onSkip, styles }) {
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const mobile = styles.isMobile;

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setErr("Please enter a name."); return; }
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/auth/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (res.ok) { onComplete(trimmed); }
      else { setErr(data.error || "Could not save name."); }
    } catch { setErr("Can't reach BYB! right now. Check your connection and try again."); }
    setLoading(false);
  };

  return (
    <div className="byb-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 400, display: "flex", alignItems: mobile ? "flex-end" : "center", justifyContent: "center", padding: mobile ? 0 : 16 }}>
      <div className={mobile ? "byb-sheet" : "byb-modal"} style={{ background: styles.surface, borderRadius: mobile ? "16px 16px 0 0" : 16, width: "100%", maxWidth: 420, padding: mobile ? "28px 20px 36px" : 40, boxSizing: "border-box", boxShadow: "0 8px 48px rgba(0,0,0,0.28)" }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <img src="/logo.png" alt="BYB!" style={{ width: 64, height: 64, borderRadius: "50%", background: "#FFF", objectFit: "contain" }} onError={(e) => { e.target.style.display = "none"; }} />
          <div style={{ marginTop: 12, fontSize: 22, fontWeight: 800, color: "var(--byb-primary-text)" }}>Welcome to BYB!</div>
        </div>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6, color: styles.text }}>What should we call you?</div>
        <div style={{ fontSize: 13, color: styles.textMuted, marginBottom: 16 }}>You can always change this later in Settings.</div>
        <input aria-label="Your name"
          style={{ ...styles.input, marginBottom: 12 }}
          placeholder="Your name (e.g. Alex)"
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        />
        {err && <div role="alert" style={{ fontSize: 13, color: "var(--byb-over-text)", marginBottom: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button style={{ ...styles.button, flex: 1, padding: 14, fontSize: 15 }} onClick={save} disabled={loading}>{loading ? "Saving…" : "Set my name"}</button>
          <button style={{ ...styles.buttonGhost }} onClick={onSkip}>Skip</button>
        </div>
      </div>
    </div>
  );
}
