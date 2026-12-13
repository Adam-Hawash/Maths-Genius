import { db } from "@/lib/db";
var _tableReady = null;
export function ensureAssistantTable() {
  if (!_tableReady) {
    _tableReady = async function() {
      try {
        await db.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS AssistantUse (id TEXT PRIMARY KEY, "studentId" TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', "refId" TEXT NOT NULL DEFAULT '', page TEXT NOT NULL DEFAULT '', "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`
        );
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS AssistantUse_studentId_refId_idx ON AssistantUse ("studentId", "refId")');
      } catch (e) {
      }
    }();
  }
  return _tableReady;
}
export async function logAssistantUse(studentId, kind, refId, page) {
  await ensureAssistantTable();
  await db.$executeRawUnsafe(
    'INSERT INTO AssistantUse (id, "studentId", kind, "refId", page, "createdAt") VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2),
    String(studentId || "").substring(0, 80),
    String(kind || "").substring(0, 20),
    String(refId || "").substring(0, 80),
    String(page || "").substring(0, 200)
  );
}
export async function countAssistantUses(studentId, refId) {
  await ensureAssistantTable();
  var rows = await db.$queryRawUnsafe(
    'SELECT COUNT(*) AS n FROM AssistantUse WHERE "studentId" = ? AND "refId" = ?',
    String(studentId || ""),
    String(refId || "")
  );
  return Math.max(0, parseInt(String(rows && rows[0] && rows[0].n || 0), 10) || 0);
}
export function assistantPenaltyFor(uses) {
  var n = Math.max(0, Math.min(Number(uses) || 0, 10));
  if (n < 2) return 0;
  return Math.min((n - 1) * 5, 10);
}
