// @ts-nocheck
/* صلاحيات الفيديو — التحصين v3 (برومبت الأمن الحرفي):
   studentId من الجلسة الموقعة — مش من الـ query. الأدمن يقدر يستعلم
   عن أي طالب. من غير جلسة → 401. */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireStudentOrAdmin } from "@/lib/student-session";
export async function GET(request) {
  try {
    var who = await requireStudentOrAdmin();
    if (who.unauthorized) {
      return NextResponse.json({ error: "سجل الدخول الأول" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    var { searchParams } = new URL(request.url);
    var studentId = who.studentId || "";
    if (who.admin) {
      studentId = searchParams.get("studentId") || "";
    }
    var videoId = searchParams.get("videoId") || "";
    if (studentId && videoId) {
      const video = await db.video.findUnique({ where: { id: videoId } });
      if (!video) return NextResponse.json({ error: "Video not found" }, { status: 404 });
      if (!video.price || video.price === 0) {
        return NextResponse.json({ hasAccess: true, reason: "free" });
      }
      const access = await db.videoAccess.findUnique({
        /* (ر17) اسم المفتاح المركب الصحيح في السكيما videoId_studentId —
           studentId_videoId كان بيرمي استثناء والراوت بيرجّع Failed بصمت */
        where: { videoId_studentId: { videoId, studentId } }
      });
      return NextResponse.json({
        hasAccess: Boolean(access),
        reason: access ? "granted" : "payment_required"
      }, { headers: { "Cache-Control": "no-store" } });
    }
    if (studentId) {
      const accesses = await db.videoAccess.findMany({
        where: { studentId },
        orderBy: { createdAt: "desc" }
      });
      return NextResponse.json({ accesses }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "studentId required" }, { status: 400 });
  } catch (error) {
    console.error("Video access error:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
