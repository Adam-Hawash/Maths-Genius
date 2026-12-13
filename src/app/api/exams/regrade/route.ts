// @ts-nocheck
import { NextResponse } from "next/server";
import { regradeExamResult } from "@/lib/regrade-core";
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
    var outcome = await regradeExamResult(resultId);
    if (!outcome) {
      return NextResponse.json({ error: "النتيجة أو الامتحان غير موجود" }, { status: 404 });
    }
    return NextResponse.json({
      success: true,
      score: outcome.score,
      maxScore: outcome.maxScore
    });
  } catch (error) {
    console.error("Exam regrade error:", error);
    return NextResponse.json({ error: "Error: " + (error.message || "Unknown") }, { status: 500 });
  }
}
