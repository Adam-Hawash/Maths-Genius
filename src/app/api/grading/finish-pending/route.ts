import { NextResponse } from "next/server";
import { finishPendingForHomeworkResult, finishPendingForExamResult } from "@/lib/finish-pending";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function POST(req) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = null;
    try {
      body = await req.json();
    } catch (e) {
    }
    var kind = String(body && body.kind || "homework");
    var resultId = String(body && body.resultId || "").trim();
    if (!resultId) return NextResponse.json({ error: "resultId مطلوب" }, { status: 400 });
    var out = kind === "exam" ? await finishPendingForExamResult(resultId) : await finishPendingForHomeworkResult(resultId);
    if (!out) return NextResponse.json({ ok: false, skipped: true });
    return NextResponse.json({ ok: true, graded: out.graded, score: out.score });
  } catch (error) {
    console.error("finish-pending error:", error);
    return NextResponse.json({ error: "حصل خطأ في استكمال التصحيح" }, { status: 500 });
  }
}
