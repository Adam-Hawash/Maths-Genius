// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { regradeHomeworkResult } from "@/lib/regrade-core";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
export const maxDuration = 180;
export async function POST(request) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = await request.json();
    var resultId = body.resultId;
    if (!resultId) {
      return NextResponse.json({ error: "مفيش resultId" }, { status: 400 });
    }
    var outcome = await regradeHomeworkResult(resultId);
    if (!outcome) {
      return NextResponse.json({ error: "النتيجة أو الواجب غير موجود" }, { status: 404 });
    }
    var graded = [];
    try {
      var rows = await db.$queryRawUnsafe(
        "SELECT writingResults FROM HomeworkResult WHERE id = ? LIMIT 1",
        resultId
      );
      if (rows && rows[0] && rows[0].writingResults) {
        var parsed = JSON.parse(rows[0].writingResults);
        if (Array.isArray(parsed)) graded = parsed;
      }
    } catch (e) {
    }
    return NextResponse.json({
      success: true,
      score: outcome.score,
      maxScore: outcome.maxScore,
      graded
    });
  } catch (error) {
    console.error("Homework regrade error:", error);
    return NextResponse.json({ error: "Error: " + (error.message || "Unknown") }, { status: 500 });
  }
}
