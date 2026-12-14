// @ts-nocheck
/* مدفوعاتي — التحصين v3 (برومبت الأمن الحرفي):
   رقم الهاتف مش إثبات هوية — studentId بيتقري من الجلسة الموقعة.
   من غير جلسة → 401. الحقول المطلوبة فقط. */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { verifyStudentRequest, verifyAdminRequest } from "@/lib/student-session";
export async function GET(request) {
  try {
    var ownBlocked = rateLimitRequest(request, {
      key: "payments-own:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتيرة أوي — استنى دقيقة"
    });
    if (ownBlocked) return ownBlocked;
    var url = new URL(request.url);
    /* هوية الطالب من الجلسة — أي studentId/phone جايين من العميل بيتتجاهلوا */
    var studentId = await verifyStudentRequest();
    if (!studentId) {
      var adm = "";
      try {
        adm = await verifyAdminRequest();
      } catch (eA) {
        adm = "";
      }
      if (!adm) {
        return NextResponse.json({ error: "غير مصرح — مفيش هوية طالب" }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }
      /* الأدمن يقدر يستعلم عن طالب محدد بالـ query */
      studentId = String(url.searchParams.get("studentId") || "").slice(0, 64);
      if (!studentId) {
        return NextResponse.json({ error: "studentId مطلوب" }, { status: 400, headers: { "Cache-Control": "no-store" } });
      }
    }
    var ownRows = await db.payment.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, videoId: true, videoTitle: true, amount: true, status: true, method: true, receiptPath: true, createdAt: true, updatedAt: true }
    });
    return NextResponse.json({ payments: ownRows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("My payments error:", error);
    return NextResponse.json({ error: "Failed to fetch payments" }, { status: 500 });
  }
}
