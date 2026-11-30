import React from "react";

// Plain-language help for reaching a home BYB! server from anywhere.
// Shown from the "Connect to my server" screen and from Settings.

const box = {
  background: "var(--byb-surface)",
  border: "1px solid var(--byb-border)",
  borderRadius: 12,
  padding: "14px 16px",
  marginBottom: 12,
};
const h2 = { fontSize: 17, margin: "22px 0 8px", color: "var(--byb-text)" };
const p = { fontSize: 15, lineHeight: 1.55, margin: "0 0 10px", color: "var(--byb-text)" };
const muted = { ...p, color: "var(--byb-text-muted)" };
const stepNo = {
  display: "inline-grid", placeItems: "center", width: 26, height: 26, borderRadius: 13,
  background: "var(--byb-primary-strong)", color: "var(--byb-on-primary)", fontWeight: 700, fontSize: 14, marginRight: 10, flex: "none",
};

function Step({ n, title, children }) {
  return (
    <div style={box}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
        <span style={stepNo}>{n}</span>
        <strong style={{ fontSize: 16 }}>{title}</strong>
      </div>
      {children}
    </div>
  );
}

export function TailscaleGuide({ onBack }) {
  return (
    <div data-testid="tailscale-guide" style={{ maxWidth: 560, margin: "0 auto", padding: "max(16px, env(safe-area-inset-top)) 16px 40px" }}>
      <button type="button" onClick={onBack} style={{ background: "none", border: 0, color: "var(--byb-primary-strong)", fontSize: 16, fontWeight: 600, padding: "10px 0", minHeight: 44, cursor: "pointer" }}>
        ‹ Back
      </button>
      <h1 style={{ fontSize: 24, margin: "4px 0 12px" }}>Using BYB! away from home</h1>

      <p style={p}>
        Your BYB! server lives at home, on your TrueNAS. When your phone is on your home Wi-Fi it can reach it.
        When you're out, it can't: your home network is closed to the outside world, which is exactly what keeps your budget private.
      </p>
      <p style={p}>
        <strong>Tailscale</strong> solves this. It's a free app that links your phone and your TrueNAS into your own private network,
        wherever you are. Nothing is opened up to the internet: only devices signed in to <em>your</em> Tailscale account can see each other.
        It's free for personal use.
      </p>

      <h2 style={h2}>Set it up once (about 10 minutes)</h2>

      <Step n={1} title="Make a Tailscale account">
        <p style={p}>Go to <strong>tailscale.com</strong> on any computer or phone and sign up. You can sign in with Google, Apple, Microsoft or GitHub.</p>
      </Step>

      <Step n={2} title="Put Tailscale on your TrueNAS">
        <p style={p}>In TrueNAS, open <strong>Apps</strong>, choose <strong>Discover Apps</strong>, search for <strong>Tailscale</strong> and install it.</p>
        <p style={p}>It asks for an <strong>auth key</strong>. Get one on the Tailscale website: <strong>Settings → Keys → Generate auth key</strong>. Copy it into TrueNAS and finish installing.</p>
        <p style={muted}>Your TrueNAS then shows up in your Tailscale account as a device.</p>
      </Step>

      <Step n={3} title="Put Tailscale on this iPhone">
        <p style={p}>Install <strong>Tailscale</strong> from the App Store, sign in with the same account, and switch it on. iPhone will ask to add a VPN configuration: say yes. That's how Tailscale makes the private link.</p>
      </Step>

      <Step n={4} title="Find your server's Tailscale address">
        <p style={p}>In the Tailscale app, find your TrueNAS in the list of devices. Its address starts with <strong>100.</strong>, for example <code>100.101.102.103</code>. Tap it to copy it.</p>
      </Step>

      <Step n={5} title="Add BYB!'s port and connect">
        <p style={p}>BYB! needs the address <em>and</em> its port number, with a colon between them, for example <code>100.101.102.103:30473</code>.</p>
        <p style={p}>To find the port: in TrueNAS open <strong>Apps</strong>, choose <strong>BYB! Budget</strong>, and look at the <strong>Web UI</strong> link or the port setting. The usual one is <strong>30473</strong>.</p>
        <p style={p}>Type that into BYB! and tap <strong>Connect</strong>.</p>
      </Step>

      <h2 style={h2}>Good to know</h2>
      <p style={p}>• The Tailscale address works at home too, so you only need one address, as long as Tailscale is switched on.</p>
      <p style={p}>• If you've given your TrueNAS a secure Tailscale name (one ending in <code>.ts.net</code>), you can type that instead.</p>
      <p style={p}>• BYB! only ever talks to the address you type. Your budget is never sent anywhere else.</p>

      <h2 style={h2}>If it won't connect</h2>
      <p style={p}>• Open the Tailscale app and check it's switched on.</p>
      <p style={p}>• Check your TrueNAS shows as connected in the Tailscale app.</p>
      <p style={p}>• Check the port number matches the one in TrueNAS.</p>
      <p style={muted}>Don't have a server? You don't need one: BYB! can keep your budget on this phone instead.</p>
    </div>
  );
}
