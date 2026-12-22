import React, { useState } from "react";

// A one-time note in the self-hosted web version: there's an iPhone app, this
// web version stays free and needs nothing else, and support is appreciated.
// Dismissed per person, in this browser.
//
// Web only. The iPhone app must never show it: pointing App Store users to a
// free alternative from inside the app is the kind of steering Apple's
// guidelines 3.1.1 and 3.1.3 forbid. Its wording on the coming subscription
// matches the iPhone app's own note (no price until the subscription ships).
const isNativeApp = () => Boolean(typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.());

export const appNoteKey = (userId) => `byb_app_note_dismissed_${userId || "anyone"}`;

export function AppStoreNote({ userId, styles }) {
  const [hidden, setHidden] = useState(() => {
    try { return isNativeApp() || localStorage.getItem(appNoteKey(userId)) === "1"; } catch { return true; }
  });
  if (hidden) return null;
  const dismiss = () => {
    try { localStorage.setItem(appNoteKey(userId), "1"); } catch { /* private mode: hide for now */ }
    setHidden(true);
  };
  return (
    <div role="note" data-testid="app-store-note" style={{ ...styles.card, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16, borderLeft: "4px solid var(--byb-primary)" }}>
      <div style={{ flex: 1, minWidth: 200 }}>
        <strong>BYB! is now on iPhone</strong>
        <div style={{ fontSize: "var(--byb-text-md)", color: styles.textMuted, lineHeight: 1.5 }}>
          Search for BYB! Budget on the App Store. It works with this server, so your household shares the same budget.
          You don't need it: this web version on your own server stays free and does everything.
          If you'd like to support the project, the iPhone app is the way to do it, and we'd really appreciate it.
          It's free for now, and a yearly subscription with the first 3 months free is coming later.
        </div>
      </div>
      <button style={styles.buttonGhost} onClick={dismiss} data-testid="app-store-note-dismiss">Got it</button>
    </div>
  );
}
