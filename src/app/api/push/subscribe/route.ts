import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { normalizeParentPhone } from "@/lib/parent-notify";
import { saveParentPushSubscription } from "@/lib/push";
export async function POST(request) {
  try {
    var body = null;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    var parentIdRaw = body ? String(body.parentId || "") : "";
    var sub = body && body.subscription ? body.subscription : null;
    var endpoint = sub ? String(sub.endpoint || "") : "";
    var p256dh = sub && sub.keys ? String(sub.keys.p256dh || "") : "";
    var auth = sub && sub.keys ? String(sub.keys.auth || "") : "";
    if (!parentIdRaw || !endpoint || !p256dh || !auth) {
      return NextResponse.json({ ok: false, error: "طلب ناقص" }, { status: 400 });
    }
    var phone = parentIdRaw;
    try {
      var parent = await db.parent.findUnique({ where: { id: parentIdRaw } });
      if (parent && parent.phone) phone = String(parent.phone);
    } catch (e) {
    }
    var normalized = normalizeParentPhone(phone);
    if (!normalized) normalized = parentIdRaw;
    var ua = request.headers.get("user-agent") || "";
    var saved = await saveParentPushSubscription(normalized, { endpoint, p256dh, auth }, ua);
    if (!saved) return NextResponse.json({ ok: false, error: "مش قادرين نحفظ الاشتراك" }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[push] subscribe error:", e);
    return NextResponse.json({ ok: false, error: "حدث خطأ مؤقت في السيرفر" }, { status: 500 });
  }
}
