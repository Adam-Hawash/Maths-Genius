// @ts-nocheck
/* بلاغ حارس أدوات المطوّر — التحصين v3 (برومبت الأمن الحرفي البند 2):
   «عطّل فورًا في الكود أي حظر حساب أو جهاز أو فرض إعادة تعيين كلمة
   المرور بناءً فقط على كشف DevTools أو بلاغ العميل».
   البلاغ ده مصدره المتصفح — مش أساس لأي إجراء يضر حسابًا.
   المطلق هنا: تسجيل في AuditLog للتلميح فقط، من غير:
   - حظر حساب (status=banned) ✓ اتشال
   - فرض mustResetPassword ✓ اتشال
   - حظر جهاز في DeviceBan ✓ اتشال
   التحذير في الواجهة فضل موجود (عدّاد + شاشة سودة مؤقتة في الجلسة)
   لكنه غير مدمّر — وبتقفل أدوات المطوّر المنصة بترجع زي ما كانت.
   الجلسات القديمة اللي اتحظرت قبل التحصين ده لسه موجودة في الداتا —
   فك الحظر الجماعي محتاج موافقة المستر (خطة معالجة في تقرير المراجعة). */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
var strikeLog = {};
var auditTableChecked = false;
async function ensureAuditLog() {
  if (auditTableChecked) return;
  auditTableChecked = true;
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS AuditLog (id TEXT PRIMARY KEY, actor TEXT DEFAULT '', actorId TEXT DEFAULT '', action TEXT DEFAULT '', target TEXT DEFAULT '', ip TEXT DEFAULT '', details TEXT DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    );
  } catch (e) {
  }
}
function clientIp(request) {
  try {
    var xf = request.headers.get("x-forwarded-for") || "";
    if (xf) return String(xf.split(",")[0] || "").trim() || "local";
  } catch (e) {
  }
  return "local";
}
function rateLimited(ip) {
  var now = Date.now();
  var arr = (strikeLog[ip] || []).filter(function(t) {
    return now - t < 6e4;
  });
  if (arr.length >= 6) {
    strikeLog[ip] = arr;
    return true;
  }
  arr.push(now);
  strikeLog[ip] = arr;
  return false;
}
export async function POST(request) {
  try {
    /* جلسة أدمن موقعة = جهاز المستر — ما بيتسجل عليه أي بلاغ */
    try {
      var adm = await verifyAdminRequest();
      if (adm) return NextResponse.json({ ok: true, admin: true });
    } catch (eAdm) {}
    await ensureAuditLog();
    var ip = clientIp(request);
    if (rateLimited(ip)) {
      return NextResponse.json({ ok: false, error: "طلبات كثيرة" }, { status: 429 });
    }
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
      body = {};
    }
    var studentId = String(body.studentId || "");
    var offense = Number(body.offense || 0);
    /* التحصين v3: تسجيل التلميح في سجل المراجعة فقط — بدون أي كتابة
       على حساب الطالب أو الجهاز. البلاغ من المتصفح مش دليل كافٍ. */
    try {
      await db.$executeRawUnsafe(
        "INSERT INTO AuditLog (id, actor, actorId, action, target, ip, details, createdAt) VALUES (?, 'guard', ?, 'devtools_report_logged_only', '', ?, ?, CURRENT_TIMESTAMP)",
        require("node:crypto").randomBytes(16).toString("hex"),
        String(studentId).slice(0, 64),
        ip.slice(0, 60),
        ("offense=" + offense + " — بلاغ العميل متسجل للتلميح فقط، مفيش أي حظر أو فرض تغيير باسورد (تحصين v3)").slice(0, 500)
      );
    } catch (eA) {
    }
    /* الرد بيرجّع warned عشان رسالة التحذير في الواجهة تشتغل زي ما هي —
       بس مفيش أي إجراء مدمّر وراها */
    return NextResponse.json({ ok: true, deleted: false, warned: true, loggedOnly: true });
  } catch (error) {
    console.error("devtools-strike error:", error);
    return NextResponse.json({ ok: false, error: "Server error" }, { status: 200 });
  }
}
