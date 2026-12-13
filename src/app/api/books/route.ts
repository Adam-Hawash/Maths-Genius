// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { gradeVariants } from "@/lib/grade-names";
export const runtime = "nodejs";
var _bookTableReady = null;
function ensureBookTable() {
  if (!_bookTableReady) {
    _bookTableReady = async function() {
      try {
        await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS Book (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', filePath TEXT NOT NULL DEFAULT '', sourceUrl TEXT NOT NULL DEFAULT '', fileName TEXT NOT NULL DEFAULT '', fileType TEXT NOT NULL DEFAULT 'application/pdf', sizeBytes INTEGER NOT NULL DEFAULT 0, grade TEXT NOT NULL DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL)");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Book ADD COLUMN sourceUrl TEXT NOT NULL DEFAULT ''");
      } catch (e2) {
      }
    }();
  }
  return _bookTableReady;
}
export async function GET(request) {
  try {
    await ensureBookTable();
    const { searchParams } = new URL(request.url);
    const grade = searchParams.get("grade");
    const where = {};
    if (grade) {
      where.OR = [
        { grade: { in: gradeVariants(grade) } }
      ];
    }
    const books = await db.book.findMany({ where, orderBy: { createdAt: "desc" } });
    const safeBooks = (books || []).map(function(b) {
      return {
        id: b.id,
        title: b.title,
        description: b.description || "",
        filePath: b.filePath || "",
        fileName: b.fileName || "",
        fileType: b.fileType || "application/pdf",
        sizeBytes: b.sizeBytes || 0,
        grade: b.grade || "",
        sourceUrl: b.sourceUrl || "",
        createdAt: b.createdAt
      };
    });
    return NextResponse.json({ books: safeBooks });
  } catch (error) {
    console.error("Public books fetch error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}
