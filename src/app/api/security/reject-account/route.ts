import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
export async function POST(request) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ ok: false, error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
      body = {};
    }
    var studentId = String(body.studentId || "");
    if (!studentId || studentId.indexOf("temp-") === 0) {
      return NextResponse.json({ ok: true, rejected: false });
    }
    var student = null;
    try {
      student = await db.student.findUnique({ where: { id: studentId } });
    } catch (e) {
      student = null;
    }
    if (!student) return NextResponse.json({ ok: true, rejected: false });
    var reason = String(body.reason || "video");
    if (reason !== "devtools" && reason !== "video") reason = "video";
    var curStatus = String(student.status || "");
    if (curStatus === "rejected" || curStatus === "refused") {
      return NextResponse.json({ ok: true, rejected: true, already: true });
    }
    var sent = [];
    try {
      if (body.deviceId) sent.push(String(body.deviceId));
      if (Array.isArray(body.candidates)) {
        for (var i = 0; i < body.candidates.length; i++) {
          if (body.candidates[i]) sent.push(String(body.candidates[i]));
        }
      }
    } catch (e) {
    }
    var owned = [student.deviceId, student.deviceFp, student.creationDeviceId, student.creationDeviceFp].filter(Boolean).map(function(x) {
      return String(x);
    });
    var deviceMatch = false;
    for (var s = 0; s < sent.length; s++) {
      if (sent[s] && owned.indexOf(sent[s]) !== -1) {
        deviceMatch = true;
        break;
      }
    }
    var noBinding = owned.length === 0;
    if (!deviceMatch && !noBinding) {
      return NextResponse.json({ ok: true, rejected: false, reason: "device-mismatch" });
    }
    try {
      await db.student.update({
        where: { id: studentId },
        data: { status: "rejected" }
      });
    } catch (e) {
      return NextResponse.json({ ok: false, error: "reject-failed" }, { status: 200 });
    }
    try {
      var details = reason === "devtools" ? "اترفض تلقائيًا: فتح أدوات المطوّر (Developer Tools) والمهلة خلصت من غير قفل — بيتحسب محاولة وصول للينكات/الكود — بيتقفل الدخول لحد ما تعيد تفعيله من تاب الطلاب المرفوضين" : "اترفض تلقائيًا: تنبيه حماية الفيديو ما اتقفلش خلال المهلة المحددة — بيتحسب محاولة يجيب لينك الفيديو — بيتقفل الدخول لحد ما تعيد تفعيله من تاب الطلاب المرفوضين";
      await db.studentActivity.create({
        data: {
          studentId,
          action: "account_rejected_video",
          details
        }
      });
    } catch (e) {
    }
    return NextResponse.json({ ok: true, rejected: true });
  } catch (error) {
    console.error("reject-account error:", error);
    return NextResponse.json({ ok: false, error: error.message || "Server error" }, { status: 200 });
  }
}
