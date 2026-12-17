#!/usr/bin/env node
// Sets up a fresh BYB! server as an App Review demo: an owner account and an
// "App Review" member account, both with known passwords, so a reviewer can
// try "My BYB! server" without access to a home network.
//
// Run it once against a brand-new, empty server (a separate container with
// its own data folder, never a real household's):
//
//   BYB_URL=https://demo.example.com \
//   DEMO_OWNER_PASSWORD='...' DEMO_REVIEW_PASSWORD='...' \
//   node scripts/seed-demo-server.mjs
//
// It refuses to touch a server that is already set up.

const base = (process.env.BYB_URL || "").replace(/\/+$/, "");
const ownerPassword = process.env.DEMO_OWNER_PASSWORD || "";
const reviewPassword = process.env.DEMO_REVIEW_PASSWORD || "";
if (!base || !ownerPassword || !reviewPassword) {
  console.error("Set BYB_URL, DEMO_OWNER_PASSWORD and DEMO_REVIEW_PASSWORD.");
  process.exit(1);
}

async function call(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} failed (${res.status}): ${json.error || "no detail"}`);
  return json;
}

const health = await call("/api/health");
console.log(`Server is running BYB! ${health.version}`);

const status = await call("/api/setup-status");
if (!status.needsSetup || !status.owner) {
  console.error("This server is already set up. Use a fresh, empty demo server.");
  process.exit(1);
}

const owner = await call("/api/auth/setup", {
  method: "POST",
  body: { userId: status.owner.id, password: ownerPassword, name: "Demo Owner", currency: "AUD", locale: "en-AU" },
});

const added = await call("/api/admin/add-user", {
  method: "POST",
  token: owner.token,
  body: { name: "App Review", role: "member" },
});

const member = await call("/api/auth/login", {
  method: "POST",
  body: { userId: added.user.id, password: added.temporaryPassword },
});
await call("/api/auth/set-password", {
  method: "POST",
  token: member.token,
  body: { currentPassword: added.temporaryPassword, newPassword: reviewPassword },
});

console.log("Demo server ready.");
console.log("  Sign in as \"App Review\" with DEMO_REVIEW_PASSWORD to review the app.");
console.log("  \"Delete my account\" removes only that member; run this script on a");
console.log("  fresh server again if a reviewer deletes it.");
