// Demo wipe — delete the SQLite DB so the app starts empty.
// GUARDED: destructive, so it refuses to run without explicit confirmation.
//   npm run demo:reset -- --force        (non-interactive / scripts)
//   npm run demo:reset                    (interactive: type RESET to confirm)
//   DEMO_RESET_ALLOW=1 npm run demo:reset (env opt-in, e.g. for CI)
import { rmSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const data = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const dbPath = process.env.DB_PATH || join(data, "delivery-brain.db");
const args = process.argv.slice(2);
const force = args.includes("--force") || args.includes("--yes") || process.env.DEMO_RESET_ALLOW === "1";

function sizeKb(p) { try { return Math.round(statSync(p).size / 1024); } catch { return 0; } }

function wipe() {
  let n = 0;
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try { rmSync(f); n++; } catch { /* not there */ }
  }
  console.log(`Wiped ${n} file(s) at ${dbPath}. Fresh start — run \`npm run demo:seed\` then \`node scripts/create-admin.js\`.`);
}

if (!existsSync(dbPath)) {
  console.log(`Nothing to wipe — no database at ${dbPath}.`);
  process.exit(0);
}

// Safety banner — this destroys all projects, work items, releases, users and logins.
console.warn(`\n  ⚠  demo:reset will PERMANENTLY DELETE the database:`);
console.warn(`     ${dbPath}  (${sizeKb(dbPath)} KB)`);
console.warn(`     This removes every project, work item, release AND all user logins.\n`);

if (force) {
  wipe();
} else if (!process.stdin.isTTY) {
  // Non-interactive and not forced → refuse, so an accidental script/pipe can't wipe data.
  console.error("  Refusing to reset without confirmation. Re-run with `--force` (or set DEMO_RESET_ALLOW=1).\n");
  process.exit(1);
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.question('  Type "RESET" to confirm, anything else to cancel: ', (ans) => {
    rl.close();
    if (ans.trim() === "RESET") { wipe(); }
    else { console.log("  Cancelled — nothing was deleted.\n"); process.exit(0); }
  });
}
