// Entry point of the iPhone app build (`npm run build:app`). The web build's
// entry is src/main.jsx; this one wraps the same app in AppShell.
import React from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "./AppShell.jsx";

// Match the budget screens' theme before they load, so the start screens don't
// flash the wrong colours: light unless Dark was chosen in Settings.
try {
  document.documentElement.dataset.theme = localStorage.getItem("byb_theme") === "dark" ? "dark" : "light";
} catch { /* default light */ }

createRoot(document.getElementById("app-root")).render(
  <React.StrictMode>
    <AppShell />
  </React.StrictMode>
);
