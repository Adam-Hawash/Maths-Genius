// @ts-nocheck
/* دخول الأدمن — التحصين v3 (برومبت الأمن الحرفي البند 4):
   شيلنا البيانات الثابتة من الكود نهائيًا (كانت مقبولة للأبد — باب خلفي
   أي حد يقرأ الكود العام يقدر يفتحه). المصادر المقبولة دلوقتي:
   1) صف الأدمن الموجود في القاعدة (بكريبت — وبيترقّى لو نص عادي).
   2) متغيرات البيئة ADMIN_EMAIL و ADMIN_PASSWORD لو الجدول فاضي
      (أول تهيئة — وكلمة السر تتخزن بكريبت من أول لحظة).
   لو مفيش صف ومفيش متغيرات بيئة: رسالة إعداد واضحة — مفيش قيمة عامة. */
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { ADMIN_COOKIE, createAdminToken, getSessionSecret } from "@/lib/admin-session";
import bcrypt from "bcryptjs";
export var maxDuration = 10;
var failLog = {};
var FAIL_WINDOW = 10 * 60 * 1e3;
var FAIL_MAX = 6;
var LOCK_MS = 10 * 60 * 1e3;
function clientIp(request) {
  try {
    var xf = request.headers.get("x-forwarded-for") || "";
    if (xf) return String(xf.split(",")[0] || "").trim() || "local";
  } catch (e) {
  }
  return "local";
}
export async function POST(request) {
  var body;
  try {
    body = await request.json();
  } catch (e) {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  var email = String(body && body.email ? body.email : "");
  var password = String(body && body.password ? body.password : "");
  if (!email || !password) {
    return NextResponse.json({ error: "البريد وكلمة المرور مطلوبين" }, { status: 400 });
  }
  var squash = function(v) {
    return String(v || "").replace(/\s+/g, "").toLowerCase();
  };
  var cleanEmail = squash(email);
  var ip = clientIp(request);
  try {
    var rec = failLog[ip];
    if (rec && rec.until > Date.now()) {
      var mins = Math.ceil((rec.until - Date.now()) / 6e4);
      return NextResponse.json({ error: "محاولات كتير غلط — استنى " + mins + " دقيقة وجرب تاني" }, { status: 429 });
    }
  } catch (eT) {
  }
  var deny = function(msg) {
    try {
      var now = Date.now();
      var r = failLog[ip];
      if (!r || now - r.firstAt > FAIL_WINDOW) {
        failLog[ip] = { n: 1, firstAt: now, until: 0 };
      } else {
        r.n++;
        if (r.n >= FAIL_MAX) r.until = now + LOCK_MS;
      }
    } catch (eF) {
    }
    return NextResponse.json({ error: msg || "البريد أو كلمة المرور غلط" }, { status: 401 });
  };
  try {
    var adminRows = [];
    try {
      adminRows = await db.$queryRawUnsafe("SELECT id, email, password, name FROM Admin");
    } catch (eQ) {
      adminRows = [];
    }
    var notInit = false;
    /* أول تهيئة فقط: لو مفيش أي صف أدمن — الإنشاء من متغيرات البيئة،
       وكلمة السر تتخزن بكريبت من أول لحظة */
    if (!adminRows || adminRows.length === 0) {
      var envEmail = String(process.env.ADMIN_EMAIL || "").trim();
      var envPassword = String(process.env.ADMIN_PASSWORD || "");
      if (envEmail && envPassword.length >= 4 && squash(envEmail) === cleanEmail) {
        var newId = require("node:crypto").randomBytes(16).toString("hex");
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "INSERT INTO Admin (id, email, password, name, createdAt, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
            newId,
            envEmail,
            bcrypt.hashSync(squash(envPassword), 10),
            "Admin"
          );
        });
        try {
          adminRows = await db.$queryRawUnsafe("SELECT id, email, password, name FROM Admin");
        } catch (eQ2) {
          adminRows = [];
        }
      } else {
        notInit = true;
      }
    }
    var admin = null;
    for (var i = 0; i < adminRows.length; i++) {
      if (squash(String(adminRows[i].email || "")) === cleanEmail) {
        admin = adminRows[i];
        break;
      }
    }
    if (!admin) return deny();
    if (notInit) {
      return deny("لم يتم تهيئة حساب الأدمن بعد — ضبط ADMIN_EMAIL و ADMIN_PASSWORD في إعدادات البيئة ثم أعد المحاولة");
    }
    var stored = String(admin.password || "");
    var pwOk = false;
    try {
      if (/^\$2[aby]\$/.test(stored)) pwOk = bcrypt.compareSync(squash(password), stored);
    } catch (eB) {
      pwOk = false;
    }
    if (!pwOk && !/^\$2[aby]\$/.test(stored)) pwOk = squash(password) === squash(stored);
    if (cleanEmail !== squash(String(admin.email || "")) || !pwOk) {
      return deny();
    }
    try {
      if (!/^\$2[aby]\$/.test(stored)) {
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "UPDATE Admin SET password = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
            bcrypt.hashSync(squash(password), 10),
            String(admin.id)
          );
        });
      }
    } catch (eH) {}
    var adminWithoutPassword = { id: admin.id, email: admin.email, name: admin.name, createdAt: admin.createdAt, updatedAt: admin.updatedAt };
    var secret = await getSessionSecret();
    var token = createAdminToken(String(admin.id), secret);
    var isHttps = false;
    try {
      isHttps = (request.headers.get("x-forwarded-proto") || "") === "https" || (new URL(request.url).protocol || "") === "https:";
    } catch (eU) {
    }
    delete failLog[ip];
    var res = NextResponse.json({
      message: "تم تسجيل الدخول",
      admin: adminWithoutPassword
    });
    res.cookies.set({
      name: ADMIN_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 90 * 24 * 60 * 60,
      secure: isHttps
    });
    return res;
  } catch (error) {
    console.error("Admin login error:", error);
    return NextResponse.json({ error: "خطأ في السيرفر" }, { status: 500 });
  }
}
