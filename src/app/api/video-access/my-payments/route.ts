// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { normPhone } from "@/lib/validate";
export async function GET(request) {
  try {
    /* التحصين v2 (الملكية): نفس قاعدة /api/payments — كان الراوت ده
       بيرجّع كل دفعات أي studentId من غير أي تحقق (ثغرة بتلف حد الكانونيكال).
       دلوقتي: لازم studentId + رقم تليفون مطابق، وأقل عدد حقول،
       وبيانات الطالب نفسه بس */
    var ownBlocked = rateLimitRequest(request, {
      key: "payments-own:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتيرة أوي — استنى دقيقة"
    });
    if (ownBlocked) return ownBlocked;
    var url = new URL(request.url);
    var studentId = String(url.searchParams.get("studentId") || "").slice(0, 64);
    var phone = url.searchParams.get("phone") || "";
    var ownPhone = normPhone(phone);
    if (!studentId || !ownPhone) {
      return NextResponse.json({ error: "غير مصرح — مفيش هوية طالب" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    var ownRows = await db.payment.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, videoId: true, videoTitle: true, amount: true, status: true, method: true, receiptPath: true, createdAt: true, updatedAt: true, studentPhone: true }
    });
    var payments = [];
    for (var i = 0; i < ownRows.length; i++) {
      if (normPhone(ownRows[i].studentPhone) === ownPhone) {
        payments.push({
          id: ownRows[i].id,
          videoId: ownRows[i].videoId,
          videoTitle: ownRows[i].videoTitle,
          amount: ownRows[i].amount,
          status: ownRows[i].status,
          method: ownRows[i].method,
          receiptPath: ownRows[i].receiptPath,
          createdAt: ownRows[i].createdAt,
          updatedAt: ownRows[i].updatedAt
        });
      }
    }
    return NextResponse.json({ payments }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("My payments error:", error);
    return NextResponse.json({ error: "Failed to fetch payments" }, { status: 500 });
  }
}
