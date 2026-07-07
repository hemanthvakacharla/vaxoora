// Excel adapter (ADR-002): offline, zero-auth, ships first. Row 1 = headers, first worksheet only.
// Header names are matched case-insensitively and tolerant of common synonyms (see HEADER_MAP).
import ExcelJS from "exceljs";

// header (lowercased) -> WorkItem field (docs/data-model.md)
const HEADER_MAP = {
  key: "external_key", id: "external_key", external_key: "external_key",
  type: "type",
  title: "title", summary: "title",
  description: "description",
  status: "status",
  sprint: "sprint",
  assignee: "assignee",
  points: "story_points", story_points: "story_points",
  parent: "parent_id", parent_id: "parent_id",
};

export async function pullWorkItems({ path }) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];

  const headerRow = sheet.getRow(1);
  const columns = []; // { col, field }
  headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
    const field = HEADER_MAP[String(cell.value ?? "").trim().toLowerCase().replace(/\s+/g, "_")];
    if (field) columns.push({ col, field });
  });

  const items = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (row.cellCount === 0) continue;
    const raw = {};
    const item = { source: "excel" };
    row.eachCell({ includeEmpty: false }, (cell, col) => { raw[headerRow.getCell(col).value] = cell.value; });
    for (const { col, field } of columns) {
      const value = row.getCell(col).value;
      item[field] = field === "story_points" ? toNumber(value) : value ?? null;
    }
    if (Object.keys(raw).length === 0) continue;
    item.raw = raw;
    items.push(item);
  }
  return items;
}

function toNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

export async function pullComments() { return []; } // excel has no comment thread

export async function postComment() { throw new Error("always-human: excel is read-only"); }
export async function updateStatus() { throw new Error("always-human: excel is read-only"); }
