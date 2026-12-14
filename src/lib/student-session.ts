import { cookies, headers } from "next/headers";
import crypto from "crypto";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";

/* ============================================================
   جلسة الطالب / ولي الأمر الموقعة على السيرفر — التحصين v3
   القاعدة (برومبت الأمن الحرفي): studentId يتقري من الجلسة
   المتحقق منها على السيرفر — مش من جسم الطلب ولا الـ query string.
   التوكن: studentId.exp.sig بإمضاء HMAC-SHA256 — زي جلسة الأدمن بالظبط.
   الكوكي: HttpOnly + SameSite=Lax (+Secure على HTTPS) — الجافاسكريبت
   في الكونسول ما يشوفهاش ولا يزوّرها.
   السر: STUDENT_SESSION_SECRET من متغيرات البيئة (>= 16 حرف) →
   وإلا سر عشوائي متخزن في SiteConfig (يتولد مرة واحدة لكل منصة) →
   وإلا سر عشوائي مؤقت للعملية (أول بأمان — الجلسات تتلغي عند إعادة
   التشغيل بس ما تبقاش قيمة عامة متوقعة أبدًا).
   ============================================================ */

export const STUDENT_COOKIE = "mg_student_sess";
export const PARENT_COOKIE = "mg_parent_sess";
export const STUDENT_SESSION_DAYS = 30;
export const PARENT_SESSION_DAYS = 30;

var _procSecret: string = "";
var _configSecretChecked = false;

async function loadConfigSecret(): Promise<string> {
  /* سر عشوائي لكل منصة — يتولد مرة واحدة ويتخزن في قاعدة البيانات
     (مش قيمة ثابتة في الكود — القاعدة دي السيرفر بس اللي يوصلها) */
  try {
    var row: any = null;
    try {
      row = await db.siteConfig.findUnique({ where: { key: "student_session_secret" } });
    } catch (e0) {
      row = null;
    }
    if (row && row.value && String(row.value).length >= 32) return String(row.value);
    var rnd = crypto.randomBytes(32).toString("hex");
    try {
      await db.siteConfig.create({ data: { key: "student_session_secret", value: rnd } });
    } catch (e1) {
      try {
        await db.siteConfig.update({ where: { key: "student_session_secret" }, data: { value: rnd } });
      } catch (e2) {
      }
    }
    _configSecretChecked = true;
    return rnd;
  } catch (e) {
    return "";
  }
}

export async function getStudentSessionSecret(): Promise<string> {
  var envSecret = String(process.env.STUDENT_SESSION_SECRET || "");
  if (envSecret.length >= 16) return envSecret;
  if (!_configSecretChecked) {
    var fromDb = await loadConfigSecret();
    if (fromDb) {
      _configSecretChecked = true;
      _procSecret = fromDb;
      return fromDb;
    }
  }
  if (!_procSecret) _procSecret = crypto.randomBytes(32).toString("hex");
  return _procSecret;
}

function timingEq(a: string, b: string): boolean {
  try {
    var ba = Buffer.from(String(a || ""), "utf8");
    var bb = Buffer.from(String(b || ""), "utf8");
    if (ba.length !== bb.length || ba.length === 0) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch (e) {
    return false;
  }
}

/* ---------- توكنات موقعة ---------- */

export async function signSessionToken(subject: string, days: number): Promise<string> {
  var exp = Date.now() + days * 24 * 60 * 60 * 1e3;
  var payload = String(subject) + "." + exp;
  var secret = await getStudentSessionSecret();
  var sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return payload + "." + sig;
}

async function verifySessionToken(token: string): Promise<string> {
  var t = String(token || "");
  var parts = t.split(".");
  if (parts.length !== 3) return "";
  var subject = parts[0];
  var exp = parseInt(parts[1], 10);
  var sig = parts[2];
  if (!subject || !exp || !isFinite(exp) || exp < Date.now()) return "";
  try {
    var secret = await getStudentSessionSecret();
    var expect = crypto.createHmac("sha256", secret).update(subject + "." + exp).digest("hex");
    if (!timingEq(sig, expect)) return "";
  } catch (e) {
    return "";
  }
  return subject;
}

/* ---------- الطالب ---------- */

export function studentSessionCookieOptions(https: boolean) {
  return {
    name: STUDENT_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: STUDENT_SESSION_DAYS * 24 * 60 * 60,
    secure: https,
  };
}

export function requestIsHttps(req: any): boolean {
  try {
    if ((req && req.headers && req.headers.get("x-forwarded-proto") || "") === "https") return true;
    if (req && req.url && (new URL(req.url).protocol || "") === "https:") return true;
  } catch (e) {
  }
  return false;
}

/* الطالب اللي معاه جلسة صالحة — أو "" لو مفيش جلسة.
   بيتأكد كمان إن الحساب لسه موجود ومش محظور/مرفوض. */
export async function verifyStudentRequest(): Promise<string> {
  try {
    var token = "";
    try {
      var c = await cookies();
      token = c.get(STUDENT_COOKIE)?.value || "";
    } catch (e0) {
      token = "";
    }
    if (!token) return "";
    var studentId = await verifySessionToken(token);
    if (!studentId) return "";
    if (!studentId.startsWith("s:")) return "";
    var sid = studentId.slice(2);
    var s: any = null;
    try {
      s = await db.student.findUnique({ where: { id: sid }, select: { id: true, status: true } });
    } catch (e2) {
      return "";
    }
    if (!s) return "";
    var st = String(s.status || "");
    if (st === "banned" || st === "rejected" || st === "refused") return "";
    return sid;
  } catch (e) {
    return "";
  }
}

export async function createStudentSessionToken(studentId: string): Promise<string> {
  return signSessionToken("s:" + String(studentId), STUDENT_SESSION_DAYS);
}

/* ---------- ولي الأمر ---------- */

export async function verifyParentRequest(): Promise<string> {
  try {
    var token = "";
    try {
      var c = await cookies();
      token = c.get(PARENT_COOKIE)?.value || "";
    } catch (e0) {
      token = "";
    }
    if (!token) return "";
    var subject = await verifySessionToken(token);
    if (!subject) return "";
    if (!subject.startsWith("p:")) return "";
    var pid = subject.slice(2);
    try {
      var p: any = await db.parent.findUnique({ where: { id: pid }, select: { id: true } });
      if (!p) return "";
    } catch (e2) {
      return "";
    }
    return pid;
  } catch (e) {
    return "";
  }
}

export async function createParentSessionToken(parentId: string): Promise<string> {
  return signSessionToken("p:" + String(parentId), PARENT_SESSION_DAYS);
}

/* ---------- تحقق الأدمن (استيراد حقيقي + إعادة تصدير للتوحيد) ---------- */
export { verifyAdminRequest };

/* ---------- مساعد موحّد: هوية الطالب للراوت ---------- */
/* يعيد { studentId } لو جلسة طالب صالحة، { admin: true } لو جلسة أدمن،
   أو { error: 401Response } لو مفيش هوية. */
export async function requireStudentOrAdmin(): Promise<{ studentId?: string; admin?: boolean; unauthorized?: boolean }> {
  var sid = await verifyStudentRequest().catch(() => "");
  if (sid) return { studentId: sid };
  try {
    var adm = await verifyAdminRequest();
    if (adm) return { admin: true };
  } catch (e) {
  }
  return { unauthorized: true };
}
