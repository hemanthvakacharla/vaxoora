// Phase M9 self-check (E11b): backup via SQLite VACUUM INTO + list + retention prune.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { existsSync, unlinkSync, readdirSync, rmdirSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m9-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const backup = await import("./src/backup.js");

const backupsDir = join(dirname(db.dbPath()), "backups");

try {
  // Seed one work item so the db has content.
  db.upsertWorkItem({ source: "test", external_key: "M9-1", type: "story", title: "Backup me", description: "x", status: "In Progress", story_points: 3 });

  const b = backup.createBackup();
  assert.ok(b.file.endsWith(".sqlite") && b.size > 0, "backup produced a non-empty .sqlite file");
  assert.ok(existsSync(join(backupsDir, b.file)), "backup file exists on disk");

  const list = backup.listBackups();
  assert.ok(list.some(x => x.file === b.file), "listBackups includes the new backup");

  // Make 2 more backups, then prune to keep 1.
  for (let i = 0; i < 2; i++) backup.createBackup();
  const pr = backup.pruneBackups(1);
  assert.ok(pr.kept === 1 && pr.removed.length >= 1, "prune keeps 1 and removes the rest");
  assert.equal(backup.listBackups().length, 1, "retention keeps N");

  assert.throws(() => backup.restoreInstructions("nope.sqlite"), "missing backup rejected");
  const ri = backup.restoreInstructions(backup.listBackups()[0].file);
  assert.ok(Array.isArray(ri.steps) && ri.steps.length >= 1, "restore instructions carry steps");

  console.log("ok — E11b: backup (VACUUM INTO) + list + retention prune");
} finally {
  if (existsSync(backupsDir)) {
    for (const f of readdirSync(backupsDir)) unlinkSync(join(backupsDir, f));
    rmdirSync(backupsDir);
  }
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
