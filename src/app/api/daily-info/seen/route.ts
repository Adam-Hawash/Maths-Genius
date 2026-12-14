// @ts-nocheck
import { NextResponse } from "next/server";
import { verifyStudentRequest } from "@/lib/student-session";
import { db } from "@/lib/db";
var _tablesReady = false;
async function ensureSeenTable() {
  if (_tablesReady) return;
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS DailyInfoView (infoId TEXT NOT NULL, studentId TEXT NOT NULL, seenAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(infoId, studentId))"
    );
    _tablesReady = true;
  } catch (e) {
  }
}
export async function POST(req) {
  try {
    var body = await req.json();
    /* التحصين v3: الطالب بيعلّم رؤية إعلاناته هو بس — من الجلسة الموقعة */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eSess) {
      sessStudent = "";
    }
    if (!sessStudent) {
      return NextResponse.json({ error: "سجل الدخول الأول" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    var studentId = sessStudent;
    var infoId = String(body.infoId || "");
    if (!studentId || !infoId) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
    await ensureSeenTable();
    try {
      await db.$executeRawUnsafe(
        "INSERT OR IGNORE INTO DailyInfoView (infoId, studentId) VALUES (?, ?)",
        infoId,
        studentId
      );
    } catch (e) {
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: "خطأ" }, { status: 500 });
  }
}
