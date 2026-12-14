// @ts-nocheck
/* بوابة المشرفين المخفية — التحصين v3 (برومبت الأمن الحرفي):
   كانت بيانات البوابة مكتوبة في كود المتصفح (الطالب يشوفها من View Source).
   دلوقتي التحقق على السيرفر بس: العميل يبعت الرقم وكلمة السر هنا،
   والسيرفر يقارن كلمة السر بحساب الأدمن في القاعدة (أو متغيرات البيئة
   عند أول تهيئة) — الكود العام ما فيهش أي كلمة سر.
   الرقم بيتبعت من متغير البيئة ADMIN_GATE_PHONE، ولو مش متظبط
   بيتم قبول الرقم القديم كـ مفتاح عرض بس (مش سر — السر هو كلمة السر). */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { passwordMatches } from "@/lib/student-auth";

var GATE_PHONE_DEFAULT = "11111111111"; /* مفتاح عرض بس — التحقق الحقيقي كلمة السر على السيرفر */

function squash(v) {
  return String(v || "").replace(/\s+/g, "").toLowerCase();
}

export async function POST(request) {
  try {
    var blocked = rateLimitRequest(request, {
      key: "sup-gate:ip:" + clientIp(request),
      limit: 5,
      message: "محاولات كتير — استنى دقيقة",
    });
    if (blocked) return blocked;
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
      return NextResponse.json({ supervisor: false }, { status: 200 });
    }
    var phone = String(body.phone || "");
    var password = String(body.password || "");
    if (!phone || !password) return NextResponse.json({ supervisor: false }, { status: 200 });
    var gatePhone = String(process.env.ADMIN_GATE_PHONE || "").trim() || GATE_PHONE_DEFAULT;
    if (squash(phone) !== squash(gatePhone)) return NextResponse.json({ supervisor: false }, { status: 200 });

    /* التحقق الحقيقي: كلمة السر لازم تطابق حساب الأدمن في القاعدة */
    var ok = false;
    try {
      var rows = await db.$queryRawUnsafe("SELECT id, password FROM Admin LIMIT 2") || [];
      for (var i = 0; i < rows.length; i++) {
        try {
          if (passwordMatches(String(rows[i].password || ""), password)) {
            ok = true;
            break;
          }
        } catch (eR) {}
      }
    } catch (eQ) {}
    if (!ok) {
      /* أول تهيئة: لو مفيش صف أدمن — نقارن بمتغيرات البيئة (بدون تخزين) */
      var envEmail = String(process.env.ADMIN_EMAIL || "").trim();
      var envPassword = String(process.env.ADMIN_PASSWORD || "");
      if (!rows.length && envEmail && envPassword.length >= 4 && squash(password) === squash(envPassword)) {
        ok = true;
      }
    }
    return NextResponse.json({ supervisor: ok }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ supervisor: false }, { status: 200 });
  }
}
