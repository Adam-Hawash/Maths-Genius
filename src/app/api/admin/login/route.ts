// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { ADMIN_COOKIE, createAdminToken, getSessionSecret, SESSION_MAX_AGE_SECONDS } from "@/lib/admin-session";
import { checkLock, recordLoginFail, recordLoginSuccess, lockMessage } from "@/lib/login-lockout";
import bcrypt from "bcryptjs";
export var maxDuration = 10;
/* (و132) بيانات الأدمن من البيئة بس بالحرف بطلب المستر:
   مفيش أي كلمة سر أو base64 في الكود العام — كل الأسرار في متغيرات البيئة.
   - ADMIN_EMAIL + ADMIN_PASSWORD: لإنشاء الحساب أول مرة ولتدوير كلمة السر فورًا
   - ADMIN_PHONE: معرّف دخول إضافي (بالخطوة الأولى والثانية)
   - حساب موجود في القاعدة؟ بيدخل بكلمة سره المتشفرة bcrypt زي ما هو
   - الاسم القديم (math genius) بيفضل مقبول كاسم دخول بس — الكلمة هي اللي بتحدد */
var LEGACY_IDS = ["mathgenius"];
function envAdminEmail() {
  return String(process.env.ADMIN_EMAIL || "").trim();
}
function envAdminPassword() {
  return String(process.env.ADMIN_PASSWORD || "");
}
function envAdminPhone() {
  return String(process.env.ADMIN_PHONE || "").trim();
}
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
  /* (و157) الحارس الأمين — القفل التصاعدي في القاعدة بدل الذاكرة:
     5 محاولات → 5د → 20د → 80د وهكذا — والأرقام من SiteConfig */
  var lockSubject = "admin:" + cleanEmail;
  try {
    var lockSt = await checkLock(lockSubject);
    if (lockSt.locked) {
      return NextResponse.json({ error: lockMessage(lockSt.minutesLeft) }, { status: 429 });
    }
  } catch (eL) {
  }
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
      /* (و157) تسجيل المحاولة في القفل التصاعدي بالقاعدة */
      recordLoginFail(lockSubject).catch(function() { });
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
    if (!adminRows || adminRows.length === 0) {
      /* (و132) أول تشغيل: الحساب بيتعمل من البيئة بس — من غير ADMIN_EMAIL/ADMIN_PASSWORD مفيش دخول (fail-closed) */
      var envEmail = envAdminEmail();
      var envPassword = envAdminPassword();
      if (!envEmail || envPassword.length < 4) {
        return NextResponse.json(
          { error: "إعداد الأدمن ناقص — ضيف ADMIN_EMAIL و ADMIN_PASSWORD في متغيرات البيئة للمنصة ثم انشر من جديد" },
          { status: 503 }
        );
      }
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
    }
    var admin = null;
    var identityOk = false;
    for (var i = 0; i < adminRows.length; i++) {
      if (squash(String(adminRows[i].email || "")) === cleanEmail) {
        admin = adminRows[i];
        identityOk = true;
        break;
      }
    }
    if (!admin) {
      /* (و132) الأسماء القديمة ورقم البيئة بيتحولوا لصف الأدمن الموجود —
         الكلمة بتتقارن bcrypt ضد الحساب المحفوظ زي أي دخول عادي */
      var envPhone0 = envAdminPhone();
      if (adminRows && adminRows.length) {
        if (LEGACY_IDS.indexOf(cleanEmail) !== -1 || (envPhone0 && cleanEmail === squash(envPhone0))) {
          admin = adminRows[0];
          identityOk = true;
        }
      }
    }
    if (!admin) {
      /* (و132) مسار الإصلاح: أول ما المستر يحط ADMIN_EMAIL/ADMIN_PASSWORD في البيئة
         ويجرب الدخول بيهم — صف الأدمن في القاعدة بيتصلح/يتعمل عليهم (bcrypt) */
      var envPassword0 = envAdminPassword();
      var envEmail0 = envAdminEmail();
      var idMatch = !!envEmail0 && (cleanEmail === squash(envEmail0) || cleanEmail === squash(envAdminPhone())) || LEGACY_IDS.indexOf(cleanEmail) !== -1 && !!envEmail0;
      if (idMatch && envPassword0.length >= 4 && squash(password) === squash(envPassword0)) {
        var existingId = "";
        try {
          var anyRows = await db.$queryRawUnsafe("SELECT id FROM Admin LIMIT 1");
          if (anyRows && anyRows.length) existingId = String(anyRows[0].id);
        } catch (eAny) {
        }
        var hashedPw = bcrypt.hashSync(squash(envPassword0), 10);
        if (existingId) {
          await safeWrite(function() {
            return db.$executeRawUnsafe(
              "UPDATE Admin SET email = ?, password = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
              envEmail0,
              hashedPw,
              existingId
            );
          });
          admin = { id: existingId, email: envEmail0, name: "Admin" };
          identityOk = true;
        } else {
          var newId0 = require("node:crypto").randomBytes(16).toString("hex");
          await safeWrite(function() {
            return db.$executeRawUnsafe(
              "INSERT INTO Admin (id, email, password, name, createdAt, updatedAt) VALUES (?, ?, ?, 'Admin', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
              newId0,
              envEmail0,
              hashedPw
            );
          });
          admin = { id: newId0, email: envEmail0, name: "Admin" };
          identityOk = true;
        }
        try {
          await db.$executeRawUnsafe(
            "INSERT INTO AuditLog (id, actor, actorId, action, target, ip, details, createdAt) VALUES (?, 'admin-login', '', 'admin_env_login', '', ?, 'دخول الأدمن ببيانات البيئة — صف الأدمن اتصلح في القاعدة', CURRENT_TIMESTAMP)",
            require("node:crypto").randomBytes(16).toString("hex"),
            ip.slice(0, 60)
          );
        } catch (eL) {
        }
      }
    }
    if (!admin) return deny();
    var stored = String(admin.password || "");
    var pwOk = false;
    try {
      if (/^\$2[aby]\$/.test(stored)) pwOk = bcrypt.compareSync(squash(password), stored);
    } catch (eB) {
      pwOk = false;
    }
    if (!pwOk && !/^\$2[aby]\$/.test(stored)) pwOk = squash(password) === squash(stored);
    /* (و132) تدوير فوري: ADMIN_PASSWORD في البيئة بيتقبل لو الحساب لسه على كلمة قديمة */
    var envPw = envAdminPassword();
    var envPwOk = envPw.length >= 4 && squash(password) === squash(envPw);
    if (!identityOk && cleanEmail !== squash(String(admin.email || "")) || (!pwOk && !envPwOk)) {
      return deny();
    }
    try {
      if (!/^\$2[aby]\$/.test(stored) || (!pwOk && envPwOk)) {
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "UPDATE Admin SET password = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
            bcrypt.hashSync(squash(password), 10),
            String(admin.id)
          );
        });
        stored = bcrypt.hashSync(squash(password), 10);
      }
    } catch (eH) {}
    var adminWithoutPassword = { id: admin.id, email: admin.email, name: admin.name, createdAt: admin.createdAt, updatedAt: admin.updatedAt };
    var secret = await getSessionSecret();
    var token = await createAdminToken(String(admin.id), secret);
    var isHttps = false;
    try {
      isHttps = (request.headers.get("x-forwarded-proto") || "") === "https" || (new URL(request.url).protocol || "") === "https:";
    } catch (eU) {
    }
    delete failLog[ip];
    try {
      await recordLoginSuccess(lockSubject); /* دخول صح — صفر العد */
    } catch (eS) {
    }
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
      /* (و157) الجلسة الزمنية — 12 ساعة بس، مش 90 يوم */
      maxAge: SESSION_MAX_AGE_SECONDS,
      secure: isHttps
    });
    return res;
  } catch (error) {
    console.error("Admin login error:", error);
    return NextResponse.json({ error: "خطأ في السيرفر" }, { status: 500 });
  }
}
