import React, { useRef, useState } from "react";
import { askConfirm } from "../components/ConfirmDialog.jsx";
import { useAppContext } from "./appContext.js";
import { PRIVACY_URL, SUPPORT_URL } from "./links.js";
import { PricingNote } from "./PricingNote.jsx";

// The phone app's own part of Settings: where the budget lives, backups,
// moving to a server, and the Face ID lock. Renders nothing on the web.
export function AppSettingsSection({ styles, sectionTitle }) {
  const app = useAppContext();
  const fileRef = useRef(null);
  const [message, setMessage] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [done, setDone] = useState("");
  const [backingUp, setBackingUp] = useState(false);
  if (!app) return null;

  const onPhone = app.connection?.mode === "phone";
  const row = { ...styles.buttonGhost, width: "100%", textAlign: "left", padding: "12px 14px", minHeight: 44, borderRadius: 8, marginBottom: 8 };
  const hint = { display: "block", fontSize: 13, color: styles.textMuted, marginTop: 2, fontWeight: 400 };

  const restore = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const ok = await askConfirm({
      title: "Replace the budget on this phone?",
      message: "Everything on this phone is replaced by the backup. Save a backup of what's here first if you might want it.",
      confirmLabel: "Replace with backup",
      danger: true,
    });
    if (!ok) return;
    setDone("");
    const result = await app.restoreBackup(await file.text());
    if (!result.ok) setMessage(result.error);
  };

  // One backup at a time. Closing the share sheet says nothing: it isn't a
  // problem, and nothing was saved.
  const backup = async () => {
    if (backingUp) return;
    setMessage("");
    setDone("");
    setBackingUp(true);
    try {
      const outcome = await app.saveBackup();
      if (outcome === "shared") setDone("Backup saved.");
      else if (outcome === "downloaded") setDone("Backup downloaded.");
    } catch {
      setMessage("The backup couldn't be saved. Try again.");
    } finally {
      setBackingUp(false);
    }
  };

  const switchPlace = async () => {
    const ok = await askConfirm({
      title: onPhone ? "Switch to a server?" : "Change server?",
      message: onPhone
        ? "You'll go back to the start screen. The budget on this phone isn't deleted: choose \"Keep using this phone\" to come back to it."
        : "You'll go back to the start screen and be signed out of this server. Nothing on the server changes.",
      confirmLabel: "Continue",
    });
    if (ok) app.changeConnection();
  };

  const toggleLock = async () => {
    setLockBusy(true);
    setMessage("");
    const result = await app.lock.setEnabled(!app.lock.enabled);
    if (!result.ok) setMessage(result.error);
    setLockBusy(false);
  };

  return (
    <div data-testid="app-settings">
      <div style={sectionTitle}>This app</div>
      <div data-testid="app-where" style={{ fontSize: 13, color: styles.textMuted, marginBottom: 10, lineHeight: 1.5 }}>
        {onPhone
          ? "Your budget is kept on this phone only. Save a backup now and then: if the phone is lost, the backup is how you get your budget back."
          : <>Connected to <strong style={{ color: styles.text, wordBreak: "break-all" }}>{app.connection?.url}</strong></>}
      </div>

      {onPhone && (
        <>
          <button data-testid="app-backup" style={row} onClick={backup} aria-busy={backingUp ? "true" : undefined}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Save a backup</span>
            <span style={hint}>{backingUp ? "Making the backup…" : "Keep it in Files, iCloud Drive or email it to yourself"}</span>
          </button>
          <button data-testid="app-restore" style={row} onClick={() => fileRef.current?.click()}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Restore from a backup</span>
            <span style={hint}>Replaces the budget on this phone</span>
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="app-restore-file" onChange={restore} />
          <button data-testid="app-move" style={row} onClick={app.startMoveToServer}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Move to a BYB! server</span>
            <span style={hint}>Share the budget with your household</span>
          </button>
        </>
      )}

      {!onPhone && (
        <button style={row} onClick={app.openTailscaleGuide}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>Using BYB! away from home</span>
          <span style={hint}>How Tailscale lets this phone reach your server anywhere</span>
        </button>
      )}

      {app.lock.available && (
        <button data-testid="app-lock" style={row} onClick={toggleLock} disabled={lockBusy} aria-pressed={app.lock.enabled}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>{app.lock.enabled ? `Turn off ${app.lock.label} lock` : `Lock with ${app.lock.label}`}</span>
          <span style={hint}>{app.lock.enabled ? "BYB! asks when it opens and after a minute away" : "Ask for your face or passcode when BYB! opens"}</span>
        </button>
      )}

      <button data-testid="app-switch" style={row} onClick={switchPlace}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{onPhone ? "Use a server instead" : "Change server"}</span>
        <span style={hint}>{onPhone ? "The budget on this phone stays, in case you come back" : "Or switch to keeping a budget on this phone"}</span>
      </button>

      <PricingNote style={{ fontSize: 13, color: styles.textMuted, lineHeight: 1.5, margin: "4px 2px 8px" }} linkStyle={{ color: "var(--byb-primary-text)" }} />

      <div data-testid="app-links" style={{ display: "flex", gap: 16, fontSize: 13, margin: "4px 2px 8px" }}>
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--byb-primary-text)" }}>Privacy policy</a>
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--byb-primary-text)" }}>Help and support</a>
      </div>

      {message && <div role="alert" style={{ fontSize: 13, color: "var(--byb-over-text)", marginTop: 4 }}>{message}</div>}
      <div role="status" style={done ? { fontSize: 13, color: "var(--byb-ok-text)", marginTop: 4 } : undefined}>{done}</div>
    </div>
  );
}
