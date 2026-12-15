// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { normalizeParentPhone } from "@/lib/parent-notify";
import { saveParentPushSubscription, saveStudentPushSubscription } from "@/lib/push";
export async function POST(request) {
  try {
    var body = null;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    var kind = body ? String(body.kind || "parent") : "parent";
    var parentIdRaw = body ? String(body.parentId || "") : "";
    var studentIdRaw = body ? String(body.studentId || "") : "";
    var sub = body && body.subscription ? body.subscription : null;
    var endpoint = sub ? String(sub.endpoint || "") : "";
    var p256dh = sub && sub.keys ? String(sub.keys.p256dh || "") : "";
    var auth = sub && sub.keys ? String(sub.keys.auth || "") : "";
    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ ok: false, error: "طلب ناقص" }, { status: 400 });
    }
    var ua = request.headers.get("user-agent") || "";

    /* (و137) اشتراك موبايل طالب — رقم الطالب لازم يطابق سجل طالب
       فعلي في المنصة (نفس قواعد الملكية) عشان مفيش حد يسجّل رقم غيره */
    if (kind === "student") {
      if (!studentIdRaw) return NextResponse.json({ ok: false, error: "طلب ناقص" }, { status: 400 });
      var phone = normStudentPhone(studentIdRaw);
      if (!phone) return NextResponse.json({ ok: false, error: "رقم غير صحيح" }, { status: 400 });
      var variants = [phone];
      if (phone.length === 11 && phone.indexOf("0") === 0) variants.push("20" + phone.slice(1));
      var found = null;
      for (var i = 0; i < variants.length; i++) {
        try {
          var rows = await db.$queryRawUnsafe("SELECT id FROM Student WHERE phone = ? LIMIT 1", variants[i]);
          if (rows && rows.length) { found = String(rows[0].id); break; }
        } catch (e2) {
        }
      }
      if (!found) return NextResponse.json({ ok: false, error: "الرقم مش مسجل كطالب" }, { status: 403 });
      var savedS = await saveStudentPushSubscription(phone, { endpoint, p256dh, auth }, ua);
      if (!savedS) return NextResponse.json({ ok: false, error: "مش قادرين نحفظ الاشتراك" }, { status: 500 });
      return NextResponse.json({ ok: true, kind: "student" });
    }

    if (!parentIdRaw) {
      return NextResponse.json({ ok: false, error: "طلب ناقص" }, { status: 400 });
    }
    var phone2 = parentIdRaw;
    try {
      var parent = await db.parent.findUnique({ where: { id: parentIdRaw } });
      if (parent && parent.phone) phone2 = String(parent.phone);
    } catch (e) {
    }
    var normalized = normalizeParentPhone(phone2);
    if (!normalized) normalized = parentIdRaw;
    var saved = await saveParentPushSubscription(normalized, { endpoint, p256dh, auth }, ua);
    if (!saved) return NextResponse.json({ ok: false, error: "مش قادرين نحفظ الاشتراك" }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[push] subscribe error:", e);
    return NextResponse.json({ ok: false, error: "حدث خطأ مؤقت في السيرفر" }, { status: 500 });
  }
}

function normStudentPhone(v) {
  var t = String(v == null ? "" : v);
  t = t.replace(/[\u0660-\u0669]/g, function(d) {
    return String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d));
  });
  var digits = t.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.indexOf("20") === 0) digits = "0" + digits.slice(2);
  else if (digits.length > 11) digits = digits.slice(digits.length - 11);
  else if (digits.length === 10 && digits.indexOf("1") === 0) digits = "0" + digits;
  return digits;
}
