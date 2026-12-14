// @ts-nocheck
import { NextResponse } from "next/server";
import { verifyStudentRequest } from "@/lib/student-session";
import { checkExamSequential, checkHwSequential } from "@/lib/sequential-guard";
export const runtime = "nodejs";
export async function GET(request) {
  try {
    var sp = new URL(request.url).searchParams;
    var kind = sp.get("kind") === "homework" ? "homework" : "exam";
    var id = String(sp.get("id") || "");
    /* التحصين v3: هوية الطالب من الجلسة الموقعة — query studentId
       بيتتجاهل للطالب (بيقتصر على قراءة حالة التتابع بتاعته) */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eSess) {
      sessStudent = "";
    }
    var studentId = sessStudent || "";
    if (!sessStudent) {
      /* من غير جلسة: مفيش حالة تتابع لأي طالب */
      return NextResponse.json({ ok: true, reason: "" });
    }
    if (!id) return NextResponse.json({ ok: true, reason: "" });
    var res = kind === "homework" ? await checkHwSequential(id, studentId) : await checkExamSequential(id, studentId);
    return NextResponse.json({ ok: !!res.ok, reason: String(res.reason || ""), code: Number(res.code || 0) });
  } catch (e) {
    return NextResponse.json({ ok: true, reason: "" });
  }
}
