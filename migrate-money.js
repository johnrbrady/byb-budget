#!/usr/bin/env node
import fs from "fs";
import { inspectMoneyBytes, migrateMoneyFile, publicInspection } from "./money-file.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const stdin = args.includes("--stdin");
const files = args.filter((arg) => !arg.startsWith("--"));

// A file already in cents never fails the inspection (the server must still
// start on it), so its problems come back as warnings. This script is the
// pre-deploy check, so it says them out loud on stderr and exits 2: distinct
// from 1 (could not read or migrate at all) and from 0 (clean).
function report(result) {
  process.stdout.write(`${JSON.stringify(publicInspection(result), null, 2)}\n`);
  for (const warning of result.warnings || []) console.error(`WARNING: ${warning}`);
  if ((result.warnings || []).length && !process.exitCode) process.exitCode = 2;
}

try {
  if (stdin) {
    const label = files[0] || "stdin";
    report({ ...inspectMoneyBytes(fs.readFileSync(0), label), wrote: false, recoveryFile: null });
  } else {
    if (!files.length) throw new Error("Usage: node migrate-money.js --dry-run <budget.json...> | --stdin <label>");
    for (const file of files) report(migrateMoneyFile(file, { dryRun }));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
