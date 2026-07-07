// Phase A self-check: descriptionHash determinism + excel adapter mapping
// Isolated DB: db.js module init would otherwise touch the real data/delivery-brain.db. Point
// DB_PATH at a temp file BEFORE importing db.js so `npm test` never mutates real data.
import assert from "node:assert";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";
import ExcelJS from "exceljs";

const tempDb = join(tmpdir(), `test-phase-a-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

const { descriptionHash } = await import("./src/db.js");
const { pullWorkItems } = await import("./src/adapters/excel.js");

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "data");
const fixturePath = join(dataDir, "_fixture.xlsx");

try {
  // Test 1: descriptionHash is deterministic and differs for different text
  const hash1a = descriptionHash("test");
  const hash1b = descriptionHash("test");
  const hash2 = descriptionHash("different");
  assert.equal(hash1a, hash1b, "descriptionHash must be deterministic");
  assert.notEqual(hash1a, hash2, "descriptionHash must differ for different text");

  // Test 2: Excel adapter maps to WorkItem contract
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet();
  sheet.addRow(["key", "type", "title", "description", "status", "points"]);
  sheet.addRow(["TASK-1", "story", "Build login", "Create login page", "In Progress", 5]);
  await wb.xlsx.writeFile(fixturePath);

  const items = await pullWorkItems({ path: fixturePath });
  assert.equal(items.length, 1, "fixture should have 1 work item");
  const item = items[0];
  assert.equal(item.external_key, "TASK-1", "external_key must match");
  assert.equal(item.type, "story", "type must match");
  assert.equal(item.title, "Build login", "title must match");
  assert.equal(item.source, "excel", "source must be 'excel'");
  assert.equal(item.story_points, 5, "story_points must be 5");
  assert.equal(typeof item.story_points, "number", "story_points must be numeric type");

  console.log("ok — phase A: store hash + excel mapping");
} finally {
  if (existsSync(fixturePath)) unlinkSync(fixturePath);
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
