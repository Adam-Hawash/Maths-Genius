import { cookies, headers } from "next/headers";
import crypto from "crypto";
import { db } from "@/lib/db";
export const ADMIN_COOKIE = "mg_admin_sess";
const SESSION_DAYS = 90;
var secretRotChecked = false;
async function ensureSecretRotated() {
  if (secretRotChecked) return;
  secretRotChecked = true;
  try {
    var flag = null;
    try {
      flag = await db.siteConfig.findUnique({ where: { key: "admin_secret_rotated_v1" } });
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
        await db.siteConfig.create({ data: { key: "admin_secret_rotated_v1", value: "1" } });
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
    /* التحصين v3 (برومبت الأمن الحرفي البند 4): الرد الاحتياطي القديم كان
       بياخد سر من DATABASE_URL — قيمة متوقعة. بدلها: سر عشوائي مؤقت
       للعملية (أول بأمان — الجلسات تتلغي عند إعادة التشغيل، وما بتبقاش
       قيمة عامة أو متوقعة أبدًا). فضّل ضبط ADMIN_SESSION_SECRET في
       إعدادات البيئة عشان الجلسات تعبر إعادة التشغيل. */
    return crypto.randomBytes(32).toString("hex");
  }
}
export function createAdminToken(adminId, secret) {
  var exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1e3;
  var payload = String(adminId) + "." + exp;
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
  if (parts.length !== 3) return "";
  var adminId = parts[0];
  var exp = parseInt(parts[1], 10);
  var sig = parts[2];
  if (!adminId || !exp || !isFinite(exp) || exp < Date.now()) return "";
  if (expectedAdminId && adminId !== String(expectedAdminId)) return "";
  try {
    var secret = await getSessionSecret();
    var expect = crypto.createHmac("sha256", secret).update(adminId + "." + exp).digest("hex");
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
