#!/usr/bin/env node
// Owner recovery, run from the container shell:
//
//   docker exec -it <container> node reset-owner.js
//
// The owner cannot be reset from inside the app (an admin resetting the owner
// would let an admin take the household over), so a forgotten owner password
// used to mean nobody could get back in. This is the way back: it needs shell
// access to the container, which is the same trust as owning the NAS.
//
// It replaces the owner's password with a temporary one, signs the owner out
// everywhere, and prints the temporary password. The owner must choose a new
// password at the next sign-in, and the temporary one expires unused after 7
// days. Nobody else's password or sessions are touched.
//
// The helpers below duplicate a few lines of server.js rather than importing
// it, because importing server.js starts the server. Keep them in step:
// writeJSON, the temporary-password alphabet and format, and the session
// record shape.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.BYB_DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "budget.json");
const PASSWORDS_FILE = path.join(DATA_DIR, "passwords.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const TEMPORARY_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const rounds = /^\d+$/.test(process.env.BYB_BCRYPT_ROUNDS || "") ? Number(process.env.BYB_BCRYPT_ROUNDS) : 12;

function readJSON(file) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${path.basename(file)} must contain a JSON object`);
  return parsed;
}

// Atomic like the server's writeJSON. Ownership is carried over from the file
// being replaced: run as root (docker exec -u 0) the new file would otherwise
// be root-owned with mode 0600, and the server, running as user 568, could no
// longer read it — every sign-in would fail.
function writeJSON(file, data) {
  const previous = fs.existsSync(file) ? fs.statSync(file) : fs.statSync(path.dirname(file));
  const temporary = `${file}.${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    try { fs.chownSync(temporary, previous.uid, previous.gid); } catch {}
  }
  fs.renameSync(temporary, file);
}

function generateTemporaryPassword() {
  const chars = Array.from({ length: 12 }, () => TEMPORARY_ALPHABET[randomInt(TEMPORARY_ALPHABET.length)]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

try {
  const data = readJSON(DATA_FILE);
  const owner = (Array.isArray(data.users) ? data.users : []).find((user) => user.role === "owner");
  if (!owner) throw new Error(`No owner account found in ${DATA_FILE}`);

  const temporaryPassword = generateTemporaryPassword();
  // Hashed in the same normalised form the server compares a typed temporary
  // password in: lower case, no dashes.
  const hash = await bcrypt.hash(temporaryPassword.replace(/-/g, ""), rounds);

  const passwords = fs.existsSync(PASSWORDS_FILE) ? readJSON(PASSWORDS_FILE) : {};
  passwords[owner.id] = { hash, mustChange: true, issuedAt: Date.now() };
  // Sessions first: if the password write then fails, the owner is at worst
  // signed out, never left with old sessions on a changed credential.
  if (fs.existsSync(SESSIONS_FILE)) {
    const sessions = readJSON(SESSIONS_FILE);
    const kept = Object.fromEntries(Object.entries(sessions).filter(([, session]) => !(session && session.userId === owner.id)));
    writeJSON(SESSIONS_FILE, kept);
  }
  writeJSON(PASSWORDS_FILE, passwords);

  console.log(`Owner password reset for ${owner.name} (${owner.id}).`);
  console.log("");
  console.log(`  Temporary password: ${temporaryPassword}`);
  console.log("");
  console.log("Sign in with it within 7 days. BYB! will ask for a new password straight away.");
  console.log("The owner has been signed out on every device. Nobody else is affected.");
} catch (error) {
  console.error(`reset-owner: ${error.message}`);
  process.exitCode = 1;
}
