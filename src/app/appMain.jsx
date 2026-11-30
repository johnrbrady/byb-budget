// Entry point of the iPhone app build (`npm run build:app`). The web build's
// entry is src/main.jsx; this one wraps the same app in AppShell.
import React from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "./AppShell.jsx";

// Match the budget screens' theme before they load, so the start screens don't
// flash the wrong colours.
try {
  const saved = localStorage.getItem("byb_theme");
  const dark = saved ? saved === "dark" : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
} catch { /* default light */ }

createRoot(document.getElementById("app-root")).render(
  <React.StrictMode>
    <AppShell />
  </React.StrictMode>
);
