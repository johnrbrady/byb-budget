import React from "react";
import { REPO_URL } from "./links.js";

// What BYB! will cost on the iPhone, and that self-hosting stays free.
//
// Worded with App Store review in mind:
// - This release sells nothing, so the note says plainly that nothing is
//   charged without the person agreeing in the App Store (guideline 2.3.1:
//   no price the app doesn't really charge, and no surprises).
// - The open-source link is to the project's own code, not to another way to
//   pay (3.1.1 and 3.1.3 forbid steering people to other purchase methods).
// - It's never a pop-up or a gate: the app works the same either way.
// Keep PRICE in step with the price set in App Store Connect.
export const PRICE = "A$12.99";

export function PricingNote({ style, linkStyle }) {
  return (
    <p data-testid="pricing-note" style={style}>
      BYB! is free for now. Later the iPhone app will be {PRICE} a year, with the first 3 months free.
      Nothing is charged unless you choose to subscribe in the App Store.
      {" "}BYB! is also open source: host it yourself and the web version is free.
      {" "}<a data-testid="repo-link" href={REPO_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>BYB! on GitHub</a>
    </p>
  );
}
