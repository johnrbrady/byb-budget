// ─────────────────────────────────────────────────────────────────────────────
// Optional Face ID / Touch ID lock for the phone app.
//
// Off until the person turns it on in Settings. When on, the app asks on
// start-up and whenever it comes back after more than a minute away. The
// phone's passcode is always accepted as a fallback, so a failed face scan
// can never lock someone out of their own budget.
// ─────────────────────────────────────────────────────────────────────────────

import { isNativeApp } from "./deviceStore.js";

const LOCK_KEY = "byb_app_lock";
export const RELOCK_AFTER_MS = 60_000;

export function lockEnabled() {
  try { return localStorage.getItem(LOCK_KEY) === "on"; } catch { return false; }
}

function setLockFlag(on) {
  try {
    if (on) localStorage.setItem(LOCK_KEY, "on");
    else localStorage.removeItem(LOCK_KEY);
  } catch { /* ignore */ }
}

async function plugin() {
  if (!isNativeApp()) return null;
  try {
    const { BiometricAuth, BiometryType } = await import("@aparajita/capacitor-biometric-auth");
    return { BiometricAuth, BiometryType };
  } catch {
    return null;
  }
}

/** @returns {Promise<{ available: boolean, label: string }>} */
export async function lockSupport() {
  const p = await plugin();
  if (!p) return { available: false, label: "Face ID" };
  try {
    const result = await p.BiometricAuth.checkBiometry();
    const label = result.biometryType === p.BiometryType.touchId ? "Touch ID" : "Face ID";
    // With no face or finger enrolled, the passcode still works.
    return { available: Boolean(result.isAvailable || result.deviceIsSecure), label };
  } catch {
    return { available: false, label: "Face ID" };
  }
}

/** @returns {Promise<boolean>} true when the person proved it is them */
export async function unlock(reason = "Unlock BYB!") {
  const p = await plugin();
  if (!p) return true;
  try {
    await p.BiometricAuth.authenticate({
      reason,
      cancelTitle: "Cancel",
      allowDeviceCredential: true,
      iosFallbackTitle: "Use passcode",
    });
    return true;
  } catch {
    return false;
  }
}

/** Turning the lock on asks once first, so nobody enables a lock they can't open. */
export async function setLockEnabled(on) {
  if (!on) { setLockFlag(false); return { ok: true }; }
  const support = await lockSupport();
  if (!support.available) return { ok: false, error: "Set up Face ID or a passcode in the iPhone's Settings first." };
  const ok = await unlock(`Turn on ${support.label} for BYB!`);
  if (!ok) return { ok: false, error: `${support.label} wasn't confirmed, so the lock is still off.` };
  setLockFlag(true);
  return { ok: true };
}

/** Calls onAway(ms) each time the app returns to the screen. */
export async function watchAppReturns(onReturn) {
  if (!isNativeApp()) return () => {};
  const { App } = await import("@capacitor/app");
  let leftAt = null;
  const handle = await App.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) leftAt = Date.now();
    else if (leftAt !== null) { onReturn(Date.now() - leftAt); leftAt = null; }
  });
  return () => handle.remove();
}
