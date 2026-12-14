import { NextResponse } from "next/server";
import { createParentSessionToken, PARENT_COOKIE, requestIsHttps } from "@/lib/student-session";
import { db, safeWrite } from "@/lib/db";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { passwordMatches, hashPassword, looksHashed } from "@/lib/student-auth";
var parentDdlDone = null;
function ensureParentTable() {
  if (!parentDdlDone) {
    parentDdlDone = async function() {
      try {
        await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS Parent (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL UNIQUE, password TEXT NOT NULL DEFAULT '', studentId TEXT NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
        try {
          await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_parent_student ON Parent(studentId)");
        } catch (e) {
        }
      } catch (e) {
        parentDdlDone = null;
      }
    }();
  }
  return parentDdlDone;
}
export async function POST(request) {
  try {
    /* التحصين v2: دخول ولي الأمر — 10 محاولات/دقيقة لكل IP ولكل رقم */
    var parBlocked = rateLimitRequest(request, {
      key: "parent-login:ip:" + clientIp(request),
      limit: 10,
      message: "محاولات دخول كتير أوي — استنى دقيقة وجرّب تاني"
    });
    if (parBlocked) return parBlocked;
    var body = null;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    var phone = body ? String(body.phone || "").trim() : "";
    var password = body ? String(body.password || "") : "";
    var normPhone = function(v) {
      var t = String(v || "");
      t = t.replace(/[٠-٩]/g, function(d) {
        return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
      });
      t = t.replace(/[۰-۹]/g, function(d) {
        return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
      });
      var digits = t.replace(/[^0-9]/g, "");
      if (digits.length === 12 && digits.indexOf("20") === 0) digits = "0" + digits.slice(2);
      else if (digits.length > 11) digits = digits.slice(digits.length - 11);
      else if (digits.length === 10 && digits.indexOf("1") === 0) digits = "0" + digits;
      return digits;
    };
    var foldArabic = function(t) {
      return t.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
    };
    var phoneNorm = normPhone(phone);
    if (!phoneNorm || !password) {
      return NextResponse.json({ error: "اكتب رقم تليفونك وباسوردك" }, { status: 400 });
    }
    try {
      await ensureParentTable();
    } catch (eDdl) {
    }
    var parent = null;
    var digitsOnly = phone.replace(/[^0-9]/g, "");
    var phoneVariants = [];
    var pushVariant = function(v) {
      if (v && phoneVariants.indexOf(v) === -1) phoneVariants.push(v);
    };
    pushVariant(phoneNorm);
    if (digitsOnly.length === 12 && digitsOnly.indexOf("20") === 0) pushVariant("0" + digitsOnly.slice(2));
    if (phoneNorm.length === 11 && phoneNorm.indexOf("0") === 0) pushVariant("20" + phoneNorm.slice(1));
    pushVariant(digitsOnly);
    for (var vi = 0; vi < phoneVariants.length; vi++) {
      try {
        parent = await safeWrite(function() {
          var pp = phoneVariants[vi];
          return db.parent.findFirst({ where: { phone: pp } });
        });
      } catch (e1) {
        try {
          var pp2 = phoneVariants[vi];
          parent = await db.parent.findFirst({ where: { phone: pp2 } });
        } catch (e2) {
        }
      }
      if (parent) break;
    }
    /* التحصين v2: مقارنة bcrypt-aware + ترقية فورية بعد أول نجاح
      (التطبيق على الطرفين بـ foldArabic عشان يحافظ على تطبيع الحروف العربية
      اللي كان بيقوله الكود القديم مع كلمات السر النصية المخزّنة) */
    if (!parent || !passwordMatches(foldArabic(String(parent.password || "")), foldArabic(password))) {
      return NextResponse.json({ error: "الباسورد أو الرقم بتاعك غلط" }, { status: 401 });
    }
    try {
      if (!looksHashed(String(parent.password || ""))) {
        await safeWrite(function() {
          return db.$executeRawUnsafe("UPDATE Parent SET password = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?", hashPassword(foldArabic(password)), String(parent.id));
        });
      }
    } catch (ePwUp) {
    }
    var student = null;
    try {
      student = await db.student.findUnique({ where: { id: parent.studentId } });
    } catch (sErr) {
    }
    /* التحصين v3: جلسة ولي أمر موقعة (كوكي HttpOnly) — parentId بعد كده
       ما بيشتغلش كBearer token في الـ URL. أولياء الأمور اللي كانوا
       متسجلين قبل كده هيسجلوا دخول مرة واحدة بس بعد النشر. */
    try {
      var pToken = await createParentSessionToken(parent.id);
      var httpsP = requestIsHttps(request);
      var pRes = NextResponse.json({
        success: true,
        parent: {
          id: parent.id,
          name: parent.name,
          phone: parent.phone,
          studentId: parent.studentId,
          student: student ? { id: student.id, name: student.name, grade: student.grade, status: student.status, isPaidAccess: !!student.isPaidAccess } : null
        }
      });
      pRes.cookies.set({
        name: PARENT_COOKIE,
        value: pToken,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
        secure: httpsP
      });
      return pRes;
    } catch (eSessP) {
      return NextResponse.json({
        success: true,
        parent: {
          id: parent.id,
          name: parent.name,
          phone: parent.phone,
          studentId: parent.studentId,
          student: student ? { id: student.id, name: student.name, grade: student.grade, status: student.status, isPaidAccess: !!student.isPaidAccess } : null
        }
      });
    }
  } catch (err) {
    console.error("Parent login error:", err);
    return NextResponse.json({ error: "حدث خطأ مؤقت في السيرفر — جرب تاني بعد لحظات" }, { status: 500 });
  }
}
