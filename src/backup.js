// E11b backup/DR (ADR-006): online snapshots via db.js backupTo (VACUUM INTO), listed/pruned on disk.
// Restore is a documented DR operation — restoreInstructions() returns steps, never hot-swaps the live connection.
import { dbPath, backupTo } from "./db.js";
import { mkdirSync, readdirSync, statSync, existsSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";

const BACKUP_DIR = join(dirname(dbPath()), "backups");
function ensureDir() { mkdirSync(BACKUP_DIR, { recursive: true }); }

export function createBackup() {
  ensureDir();
  const name = `db-${new Date().toISOString().replace(/[:.]/g, "-")}.sqlite`;
  const dest = join(BACKUP_DIR, name);
  backupTo(dest);
  const s = statSync(dest);
  return { file: name, size: s.size, created_at: new Date().toISOString() };
}

export function listBackups() {
  ensureDir();
  return readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith(".sqlite"))
    .map((f) => {
      const s = statSync(join(BACKUP_DIR, f));
      return { file: f, size: s.size, created_at: s.mtime.toISOString() };
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export function pruneBackups(keep = 10) {
  const all = listBackups();
  const removed = [];
  for (const b of all.slice(keep)) {
    unlinkSync(join(BACKUP_DIR, b.file));
    removed.push(b.file);
  }
  return { kept: Math.min(keep, all.length), removed };
}

export function restoreInstructions(file) {
  const p = join(BACKUP_DIR, file);
  if (!existsSync(p)) throw new Error("backup not found");
  return { file, path: p, steps: ["Stop the server", "Copy this file over " + dbPath() + " (and remove -wal/-shm)", "Restart the server"] };
}
