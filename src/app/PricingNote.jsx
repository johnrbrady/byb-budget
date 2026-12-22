import React from "react";
import { REPO_URL } from "./links.js";

// What's planned for BYB! on the iPhone, and that self-hosting stays free.
//
// Worded with App Store review in mind:
// - No price yet. This release sells nothing, and guideline 2.3.1 bars
//   promoting a price the app doesn't charge. The price goes in when the
//   subscription ships, from StoreKit, so each country sees its own.
// - It says plainly that nothing is charged without the person subscribing
//   in the App Store, so there are no surprises.
// - The open-source link is to the project's own code, not to another way to
//   pay (3.1.1 and 3.1.3 forbid steering people to other purchase methods).
// - It's never a pop-up or a gate: the app works the same either way.
export function PricingNote({ style, linkStyle }) {
  return (
    <p data-testid="pricing-note" style={style}>
      BYB! is free for now. A yearly subscription is coming to the iPhone app later, with the first 3 months free.
      Nothing is charged unless you choose to subscribe in the App Store.
      {" "}BYB! is also open source: host it yourself and the web version is free.
      {" "}<a data-testid="repo-link" href={REPO_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>BYB! on GitHub</a>
    </p>
  );
}
