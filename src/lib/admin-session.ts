import { cookies, headers } from "next/headers";
import crypto from "crypto";
import { db } from "@/lib/db";
export const ADMIN_COOKIE = "mg_admin_sess";
/* (و157) الجلسة الزمنية — بالحرف بطلب المستر:
   «المنصة كانت حافظة ان ده ادمن فبتدخلني على طول — انا عايزها بوقت مش بالجهاز».
   الجلسة كوكي HttpOnly صالحة 12 ساعة بس — من غير أي حفظ دائم على الجهاز،
   وبعد الـ 12 ساعة لازم دخول جديد بكلمة السر. وعصر الجلسة (epoch): أي
   bump بيقتل كل الكوكيز القديمة فورًا حتى لو لسه داخل وقتها. */
export var SESSION_HOURS = 12;
export var SESSION_MAX_AGE_SECONDS = SESSION_HOURS * 60 * 60;

/* عصر جلسات الأدمن — رقم في SiteConfig بيزيد بـ bumpAdminEpoch فكل
   التوكنات الموقعة بعصر أقدم بترفض فورًا (خروج جماعي لأي جهاز). */
export async function getAdminEpoch() {
  try {
    var row = await db.siteConfig.findUnique({ where: { key: "admin_session_epoch" } });
    var n = parseInt(String(row && row.value || "0"), 10);
    if (isFinite(n) && n > 0) return n;
    await db.siteConfig.create({ data: { key: "admin_session_epoch", value: "1" } }).catch(function() { });
    return 1;
  } catch (e) {
    return 1;
  }
}

export async function bumpAdminEpoch() {
  var cur = await getAdminEpoch();
  var next = cur + 1;
  try {
    await db.siteConfig.upsert({
      where: { key: "admin_session_epoch" },
      create: { key: "admin_session_epoch", value: String(next) },
      update: { value: String(next) }
    });
  } catch (eU) {
    try {
      await db.$executeRawUnsafe("INSERT OR REPLACE INTO SiteConfig (key, value, updatedAt) VALUES ('admin_session_epoch', ?, CURRENT_TIMESTAMP)", String(next));
    } catch (eR) { }
  }
  return next;
}
/* (و151) علم التدوير اترقّى لـ v2 — السر القديم اتسرّب في bundle المنصة واتنشر لكل زائر (اكتشفه الفاحص) — أول إقلاع بعد النشر بيلد سر جلسات أدمن جديد تمامًا فكل الكوكي القديمة بتبقى ملغاة */
var secretRotChecked = false;
async function ensureSecretRotated() {
  if (secretRotChecked) return;
  secretRotChecked = true;
  try {
    var flag = null;
    try {
      flag = await db.siteConfig.findUnique({ where: { key: "admin_secret_rotated_v2" } });
    } catch (e0) {
    }
    if (!flag || flag.value !== "1") {
      var rnd = crypto.randomBytes(32).toString("hex");
      try {
        await db.siteConfig.upsert({
          where: { key: "admin_session_secret" },
          update: { value: rnd, updatedAt: /* @__PURE__ */ new Date() },
          create: { key: "admin_session_secret", value: rnd }
        });
      } catch (e1) {
      }
      try {
        await db.siteConfig.deleteMany({
          where: { key: { in: ["session_secret", "test_check_only", "test check only", "id", "isAdmin", "role", "name", "totalPoints", "hwtovideo api key", "guard_countdown_seconds", "student_auto_approve", "device_reset_v3"] } }
        });
      } catch (e2) {
      }
      try {
        await db.siteConfig.create({ data: { key: "admin_secret_rotated_v2", value: "1" } });
      } catch (e3) {
      }
    }
  } catch (e) {
  }
}
export async function getSessionSecret() {
  await ensureSecretRotated();
  var envSecret = String(process.env.ADMIN_SESSION_SECRET || "");
  if (envSecret.length >= 16) return envSecret;
  try {
    var row = null;
    try {
      row = await db.siteConfig.findUnique({ where: { key: "admin_session_secret" } });
    } catch (e0) {
    }
    if (row && row.value && String(row.value).length >= 16) return String(row.value);
    var rnd = crypto.randomBytes(32).toString("hex");
    try {
      await db.siteConfig.create({ data: { key: "admin_session_secret", value: rnd } });
    } catch (e1) {
      try {
        await db.siteConfig.update({ where: { key: "admin_session_secret" }, data: { value: rnd } });
      } catch (e2) {
      }
    }
    return rnd;
  } catch (e) {
    return crypto.createHash("sha256").update(String(process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || "mg") + ":mg-admin-session").digest("hex");
  }
}
export async function createAdminToken(adminId, secret) {
  var epoch = await getAdminEpoch();
  var exp = Date.now() + SESSION_MAX_AGE_SECONDS * 1e3;
  /* توكن 4 أجزاء: id.epoch.exp.sig — التوكنات القديمة (3 أجزاء) بترفض فورًا */
  var payload = String(adminId) + "." + epoch + "." + exp;
  var sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return payload + "." + sig;
}
function timingEq(a, b) {
  try {
    var ba = Buffer.from(String(a || ""), "utf8");
    var bb = Buffer.from(String(b || ""), "utf8");
    if (ba.length !== bb.length || ba.length === 0) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch (e) {
    return false;
  }
}
export async function verifyAdminToken(token, expectedAdminId) {
  var t = String(token || "");
  var parts = t.split(".");
  if (parts.length !== 4) return ""; /* التوكن القديم 3 أجزاء = مش صالح */
  var adminId = parts[0];
  var epoch = parseInt(parts[1], 10);
  var exp = parseInt(parts[2], 10);
  var sig = parts[3];
  if (!adminId || !epoch || !exp || !isFinite(exp) || exp < Date.now()) return "";
  if (expectedAdminId && adminId !== String(expectedAdminId)) return "";
  try {
    var curEpoch = await getAdminEpoch();
    if (epoch !== curEpoch) return ""; /* عصر أقدم = الجلسة اتلغت جماعيًا */
    var secret = await getSessionSecret();
    var expect = crypto.createHmac("sha256", secret).update(adminId + "." + epoch + "." + exp).digest("hex");
    if (!timingEq(sig, expect)) return "";
  } catch (e) {
    return "";
  }
  return adminId;
}
export async function verifyAdminRequest(expectedAdminId) {
  try {
    var token = "";
    try {
      var c = await cookies();
      token = c.get(ADMIN_COOKIE)?.value || "";
    } catch (e0) {
    }
    if (!token) {
      try {
        var h = await headers();
        token = h.get("x-mg-admin-token") || "";
      } catch (e1) {
      }
    }
    if (!token) return "";
    var adminId = await verifyAdminToken(token, expectedAdminId);
    if (!adminId) return "";
    var a = null;
    try {
      a = await db.admin.findUnique({ where: { id: adminId } });
    } catch (e2) {
    }
    if (!a) return "";
    return adminId;
  } catch (e) {
    return "";
  }
}
