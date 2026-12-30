// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { verifyAdminRequest, getSessionSecret } from "@/lib/admin-session";
import { makeLibsqlClient, ensureSchema } from "@/lib/ensure-schema";
import { gradeWhere, storeGrade } from "@/lib/grade-names";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { checkLock, recordLoginFail, recordLoginSuccess, lockMessage } from "@/lib/login-lockout";
import { passwordMatches, storePassword, looksHashed, hashPassword } from "@/lib/student-auth";
import { encPw, adminPasswordOut, kickPasswordVaultBackfill } from "@/lib/password-vault";
import { createStudentToken, getStudentSessionSecret, STUDENT_COOKIE, studentCookieOptions } from "@/lib/student-session";
var schemaReady = null;
function ensureStudentSchema() {
  if (!schemaReady) {
    schemaReady = async function() {
      try {
        var client = makeLibsqlClient();
        if (client) {
          try {
            await ensureSchema(client);
          } finally {
            try {
              await client.close();
            } catch (e2) {
            }
          }
        }
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Student ADD COLUMN groupId TEXT DEFAULT ''");
      } catch (e) {
      }
      /* (و156) خزنة كلمات السر — عمود النسخة المتشفّرة + ترميم النصوص الصريحة القديمة */
      try {
        await db.$executeRawUnsafe("ALTER TABLE Student ADD COLUMN passwordEnc TEXT DEFAULT ''");
      } catch (ePw) {
      }
      try {
        kickPasswordVaultBackfill();
      } catch (ePwK) {
      }
      try {
        var flag = null;
        try {
          flag = await db.siteConfig.findUnique({ where: { key: "device_reset_v5" } });
        } catch (e0) {
        }
        if (!flag || flag.value !== "1") {
          try {
            await db.student.updateMany({
              data: { deviceId: "", deviceFp: "", deviceTraits: "", creationDeviceId: "", creationDeviceFp: "", allowAllDevices: false }
            });
            try {
              await db.siteConfig.create({ data: { key: "device_reset_v5", value: "1" } });
            } catch (e1) {
              try {
                await db.siteConfig.update({ where: { key: "device_reset_v5" }, data: { value: "1" } });
              } catch (e2) {
              }
            }
            console.log("[device-reset-v5] تم فك ربط كل الأجهزة القديمة — أول تسجيل دخول بعد كده بيربط الحساب بجهازه للأبد");
          } catch (e3) {
            console.error("[device-reset-v5] failed:", e3);
          }
        }
      } catch (eReset) {
      }
      /* (وN17) فك القفل النهائي عن صفحة الطالب — طلب المستر: «صفحة الطالب
         مقفول أمها ليه؟» — الطلاب كانوا بيتقفلوا بره لما الحساب يتربط بجهاز
         قديم (واتساب داخل التطبيق / متصفح تاني / مسح بيانات المتصفح / تليفون
         جديد) ويرجّع 403 «مربوط بجهاز تاني». المسح ده بيتعمل مرة واحدة
         بعلامة siteConfig: كل الحسابات بترجع حرة تفتح من أي جهاز، وسياسة
         الدخول الجديدة (تحت) بقت شافية — الجهاز الجديد بيرتبط تلقائيًا من
         غير أي قفل، مع سجل StudentActivity للمراجعة عند المستر */
      try {
        var flag6 = null;
        try {
          flag6 = await db.siteConfig.findUnique({ where: { key: "device_reset_v6" } });
        } catch (e0x) {
        }
        if (!flag6 || flag6.value !== "1") {
          try {
            await db.student.updateMany({
              data: { deviceId: "", deviceFp: "", deviceTraits: "", creationDeviceId: "", creationDeviceFp: "" }
            });
            try {
              await db.siteConfig.create({ data: { key: "device_reset_v6", value: "1" } });
            } catch (e1x) {
              try {
                await db.siteConfig.update({ where: { key: "device_reset_v6" }, data: { value: "1" } });
              } catch (e2x) {
              }
            }
            console.log("[device-reset-v6] تم فك قفل الجهاز عن كل الحسابات نهائيًا — الدخول بقى شافي من أي جهاز");
          } catch (e3x) {
            console.error("[device-reset-v6] failed:", e3x);
          }
        }
      } catch (eReset6) {
      }
      /* (و159) توحيد حالة الطلاب مع منصة مستر شريف بالحرف — سبب شكوى المستر:
         «انا بدخل المنصة في منصة مستر شريف بتيجي كده، انا عاوزها كده بس
         زي في منصة مستر وائل» — الطلاب المسجلين من صفحة التسجيل حالتهم
         «active» فكانوا بيقدروا يدخلوا المنصة عادي لكن تحدي الـ XP بيرفضهم
         (بيقبل approved/paid بس) فالكارت الأسود والإشعار ما بيجيش لهم خالص.
         التحويل ده مرة واحدة بعلامة siteConfig — كل الطلاب بقوا مقبولين
         زي منصة مستر شريف بالظبط (نفس الكود ونفس العلامة). */
      try {
        var migFlag = null;
        try {
          migFlag = await db.siteConfig.findUnique({ where: { key: "status_active_migration_v1" } });
        } catch (eM0) {
        }
        if (!migFlag || migFlag.value !== "1") {
          var migrated = 0;
          try {
            migrated = await db.$executeRawUnsafe("UPDATE Student SET status = 'approved' WHERE status = 'active'");
          } catch (eM1) {
          }
          try {
            await db.siteConfig.create({ data: { key: "status_active_migration_v1", value: "1" } });
          } catch (eM2) {
            try {
              await db.siteConfig.update({ where: { key: "status_active_migration_v1" }, data: { value: "1" } });
            } catch (eM3) {
            }
          }
          if (migrated > 0) console.log("[status-migration-v1] تم تحويل " + migrated + " طالب من active إلى approved — تحدي الـ XP والإشعار هييجي لكل الطلاب زي منصة مستر شريف");
        }
      } catch (eMig) {
      }
    }();
  }
  return schemaReady;
}
function pickDeviceIds(candidates) {
  var uuids = [];
  var dv3 = [];
  var dv2 = [];
  for (var i = 0; i < candidates.length; i++) {
    var c = candidates[i];
    if (!c) continue;
    if (c.indexOf("dev_") === 0) {
      if (uuids.indexOf(c) === -1) uuids.push(c);
    } else if (c.indexOf("dv3_") === 0) {
      if (dv3.indexOf(c) === -1) dv3.push(c);
    } else if (c.indexOf("dv2_") === 0) {
      if (dv2.indexOf(c) === -1) dv2.push(c);
    }
  }
  return { uuid: uuids[0] || "", fp: dv3[0] || dv2[0] || "", uuids, dv3, dv2 };
}
function parseTraitsJson(s) {
  try {
    if (!s || typeof s !== "string" || s.length < 10 || s.length > 4e3) return null;
    var o = JSON.parse(s);
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    return o;
  } catch (e) {
    return null;
  }
}
function dimsPair(t) {
  var a = parseInt(t.sw || "0", 10) || 0;
  var b = parseInt(t.sh || "0", 10) || 0;
  return a < b ? a + "x" + b : b + "x" + a;
}
function traitsMatchSameDevice(stored, fresh) {
  if (!stored || !fresh) return false;
  if (stored.fallback === "1" || fresh.fallback === "1") return false;
  if (dimsPair(stored) !== dimsPair(fresh)) return false;
  var hard = ["platform"];
  for (var i = 0; i < hard.length; i++) {
    if (String(stored[hard[i]] || "") !== String(fresh[hard[i]] || "")) return false;
  }
  var keys = ["ua", "lang", "langs", "cd", "aw", "ah", "cores", "mem", "touch", "tz", "canvas", "webgl"];
  var hit = 0;
  for (var j = 0; j < keys.length; j++) {
    if (String(stored[keys[j]] || "") === String(fresh[keys[j]] || "")) hit++;
  }
  return hit / keys.length >= 0.7;
}
var LEGACY_IDS = ["null", "undefined", "dev_null", "none", ""];
function cleanId(v) {
  var s = String(v || "").trim();
  return LEGACY_IDS.indexOf(s) !== -1 ? "" : s;
}
function scrubStudentOut(s) {
  if (!s) return s;
  try {
    var c = Object.assign({}, s);
    delete c.password;
    delete c.deviceId;
    delete c.deviceFp;
    delete c.deviceTraits;
    delete c.creationDeviceId;
    delete c.creationDeviceFp;
    return c;
  } catch (e) {
    return s;
  }
}
var DEVICE_TYPES = ["mobile", "tablet", "computer"];
function pickDeviceType(v) {
  return typeof v === "string" && DEVICE_TYPES.indexOf(v) !== -1 ? v : "";
}
export async function GET(request) {
  try {
    await ensureStudentSchema();
    var searchParams = new URL(request.url).searchParams;
    var phone = searchParams.get("phone");
    var grade = searchParams.get("grade");
    var status = searchParams.get("status");
    var keyword = searchParams.get("keyword");
    var page = parseInt(searchParams.get("page") || "1");
    var pageSize = parseInt(searchParams.get("pageSize") || "20");
    if (phone) {
      /* التحصين v2: تسجيل دخول الطالب = راوت حساس — 10 محاولات/دقيقة
         لكل IP ولكل رقم، والمحاولة 11 بترجّع 429 من غير ما تلمس الداتا */
      var loginBlocked = rateLimitRequest(request, {
        key: "stu-login:ip:" + clientIp(request),
        limit: 10,
        message: "محاولات دخول كتير أوي — استنى دقيقة وجرّب تاني"
      });
      if (loginBlocked) return loginBlocked;
      var noStore0 = { "Cache-Control": "no-store" };
      /* (و157) الحارس الأمين — قفل تصاعدي على دخول الطالب بالحاسوب */
      var lockKeyPhone0 = String(phone || "").replace(/[^0-9]/g, "").slice(-11);
      var lockSubject0 = "student:" + (lockKeyPhone0 || clientIp(request));
      try {
        var stuLock0 = await checkLock(lockSubject0);
        if (stuLock0.locked) {
          return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "locked", error: lockMessage(stuLock0.minutesLeft) }, { status: 429, headers: noStore0 });
        }
      } catch (eLK0) {
      }
      var password = searchParams.get("password") || "";
      var candidates = [];
      try {
        var rawIds = JSON.parse(searchParams.get("deviceIds") || "[]");
        if (Array.isArray(rawIds)) {
          for (var ci = 0; ci < rawIds.length; ci++) {
            if (typeof rawIds[ci] === "string" && rawIds[ci] && candidates.indexOf(rawIds[ci]) === -1) candidates.push(rawIds[ci]);
          }
        }
      } catch (e) {
      }
      var deviceIdParam = searchParams.get("deviceId") || "";
      if (deviceIdParam && candidates.indexOf(deviceIdParam) === -1) candidates.unshift(deviceIdParam);
      var current = pickDeviceIds(candidates);
      var normLoginPhone = function(v) {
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
      var phoneVariants = [phone];
      var phoneNorm = normLoginPhone(phone);
      if (phoneNorm && phoneVariants.indexOf(phoneNorm) === -1) phoneVariants.push(phoneNorm);
      if (phoneNorm.length === 11 && phoneNorm.indexOf("0") === 0) {
        var phoneIntl = "20" + phoneNorm.slice(1);
        if (phoneVariants.indexOf(phoneIntl) === -1) phoneVariants.push(phoneIntl);
      }
      var noStore = { "Cache-Control": "no-store" };
      try {
        var student = null;
        var findByPhone = function(p) {
          return safeWrite(function() {
            return db.student.findFirst({ where: { phone: p } });
          });
        };
        try {
          student = await findByPhone(phoneVariants[0]);
          if (!student) {
            for (var pvi = 1; pvi < phoneVariants.length; pvi++) {
              student = await findByPhone(phoneVariants[pvi]);
              if (student) break;
            }
          }
        } catch (qErr) {
          await ensureStudentSchema();
          student = await findByPhone(phoneVariants[0]);
          if (!student) {
            for (var pvj = 1; pvj < phoneVariants.length; pvj++) {
              student = await findByPhone(phoneVariants[pvj]);
              if (student) break;
            }
          }
        }
        if (!student) {
          /* التحصين v2: الرد بقى 403 Forbidden — مفيش أي بيانات،
             ومن غير حقل error عشان بوابة ولي الأمر في الواجهة تشتغل زي ما هي */
          return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "not_found" }, { status: 403, headers: noStore });
        }
        var loginBlockedAcc = rateLimitRequest(request, {
          key: "stu-login:acc:" + normLoginPhone(phone),
          limit: 10,
          message: "محاولات دخول كتير أوي على الرقم ده — استنى دقيقة وجرّب تاني"
        });
        if (loginBlockedAcc) return loginBlockedAcc;
        var normPwd = function(v) {
          var t = String(v || "");
          t = t.replace(/[٠-٩]/g, function(d) {
            return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
          });
          t = t.replace(/[۰-۹]/g, function(d) {
            return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
          });
          return t.replace(/\s+/g, "").trim().toLowerCase();
        };
        /* التحصين v2: مقارنة bcrypt-aware — لو المخزّن نص عادي بيتقارن
           مطبّع وبيترقّى لبكريبت فورًا بعد أول دخول ناجح */
        var storedPw = String(student.password || "");
        var pwOk = passwordMatches(storedPw, password);
        if (!password || !pwOk) {
          /* (و157) غلطة دخول — بتتسجّل في القفل التصاعدي */
          try {
            await recordLoginFail(lockSubject0);
          } catch (eLF0) {
          }
          return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "wrong_password" }, { status: 403, headers: noStore });
        }
        try {
          await recordLoginSuccess(lockSubject0); /* دخول صح — صفر العد */
        } catch (eLS0) {
        }
        /* (و150 التحصين) اتشالت «الترقية لبكريبت بعد أول دخول» — هي كانت اللي
           بتحوّل كلمات سر الطلاب لحاشات مش مقروءة في لوحة التحكم وتخلي
           «الباسورد الصح بيتقول غلط» للمسارات القديمة. المقارنة نفسها
           بقى bcrypt-aware للهashes القديمة الموجودة أصلًا (في المكتبة)
           (و156 خزنة كلمات السر) اللي عنده حاش قديم ومفيش نسخة صريحة:
           أول دخول صح بنمسك النص الصريح من دخوله وبنسجّله متشفّر AES —
           كلمة السر بتظهر للمستر في اللوحة أوتوماتيك من غير أي خطوة يدوية */
        try {
          if (!String(student.passwordEnc || "")) {
            var vaultPlain = looksHashed(String(student.password || ""))
              ? storePassword(password)
              : String(student.password || "");
            if (vaultPlain) {
              var vaultEnc = await encPw(vaultPlain);
              if (vaultEnc) {
                await db.student.update({ where: { id: student.id }, data: { passwordEnc: vaultEnc } });
                student.passwordEnc = vaultEnc;
              }
            }
          }
        } catch (eVault) {
        }
        var st = student.status;
        if (st === "rejected" || st === "refused") {
          return NextResponse.json(
            { students: [], deviceBlocked: false, error: "⛔ حسابك اترفض من المنصة — لو عندك استفسار كلم المستر وهو اللي يقدر يرجّع حسابك من لوحة التحكم" },
            { status: 403 }
          );
        }
        if (st === "banned") {
          return NextResponse.json(
            { students: [], deviceBlocked: false, banned: true, error: "⛔ اتقفل الحساب ده من المنصة — فتح أدوات المطوّر بعد التحذير. كلم المستر عشان يراجع الحالة وهو اللي يقدر يفتحه تاني" },
            { status: 403 }
          );
        }
        var allowAll = !!student.allowAllDevices;
        if (!allowAll) {
          var storedId = cleanId(student.deviceId);
          var storedFp = cleanId(student.deviceFp);
          if (!storedId) storedId = cleanId(student.creationDeviceId);
          if (!storedFp) storedFp = cleanId(student.creationDeviceFp);
          var freshTraits = parseTraitsJson(searchParams.get("deviceTraits") || "");
          var freshTraitsStr = freshTraits ? JSON.stringify(freshTraits) : "";
          var storedTraits = parseTraitsJson(student.deviceTraits || "");
          var inDeviceType = pickDeviceType(searchParams.get("deviceType"));
          var uuidOk = !!storedId && storedId.indexOf("dev_") === 0 && current.uuids.indexOf(storedId) !== -1;
          var fpOk = !uuidOk && !!storedFp && current.dv3.concat(current.dv2).indexOf(storedFp) !== -1;
          var traitsOk = !uuidOk && !fpOk && traitsMatchSameDevice(storedTraits, freshTraits);
          if (!storedId && !storedFp) {
            var bindId = current.uuid || "";
            var bindFp = current.fp || "";
            if (bindId || bindFp) {
              try {
                await db.student.update({
                  where: { id: student.id },
                  data: {
                    deviceId: bindId,
                    deviceFp: bindFp,
                    creationDeviceId: bindId,
                    creationDeviceFp: bindFp,
                    deviceTraits: freshTraitsStr,
                    deviceType: inDeviceType || student.deviceType || ""
                  }
                });
                student.deviceId = bindId;
                student.deviceFp = bindFp;
                try {
                  await db.studentActivity.create({
                    data: { studentId: student.id, action: "device_bound", details: "الجهاز ده بقى جهاز الحساب — أول تسجيل دخول (نوع الجهاز: " + (inDeviceType || "غير معروف") + ")" }
                  });
                } catch (aErr) {
                }
              } catch (bErr) {
                console.error("Device bind error:", bErr);
              }
            }
          } else if (!uuidOk && !fpOk && !traitsOk) {
            /* (وN17) فك قفل الجهاز نهائيًا بطلب المستر — «صفحة الطالب مقفول
               أمها ليه؟» — تغيير الجهاز (تليفون جديد / متصفح تاني / واتساب
               داخل التطبيق / مسح بيانات المتصفح) ما بيقفلش الحساب تاني:
               الحساب بيرتبط نفسه بالجهاز الجديد والدخول بيكمل عادي، وكل
               تغيير بيتسجل في StudentActivity عشان المستر يقدر يراجع أي
               مشاركة حسابات من لوحة التحكم من غير ما نمنع أي طالب */
            try {
              var swId = current.uuid || "";
              var swFp = current.fp || "";
              await db.student.update({
                where: { id: student.id },
                data: {
                  deviceId: swId,
                  deviceFp: swFp,
                  creationDeviceId: swId,
                  creationDeviceFp: swFp,
                  deviceTraits: freshTraitsStr || student.deviceTraits || "",
                  deviceType: inDeviceType || student.deviceType || ""
                }
              });
              student.deviceId = swId;
              student.deviceFp = swFp;
            } catch (swErr) {
              console.error("Device self-heal rebind error:", swErr);
            }
            try {
              var swCount = await db.studentActivity.count({
                where: { studentId: student.id, action: "device_switched", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1e3) } }
              });
              if (swCount < 10) {
                await db.studentActivity.create({
                  data: {
                    studentId: student.id,
                    action: "device_switched",
                    details: "دخل من جهاز جديد واتربط بيه تلقائيًا — نوع الجهاز: " + (inDeviceType || "غير معروف")
                  }
                });
              }
            } catch (bErr2) {
            }
          } else {
            var needUpdate = false;
            var upd = {};
            if (uuidOk && current.uuid && current.uuid !== storedId) {
              upd.deviceId = current.uuid;
              upd.creationDeviceId = current.uuid;
              needUpdate = true;
            }
            if (current.fp && current.fp !== (student.deviceFp || "")) {
              upd.deviceFp = current.fp;
              upd.creationDeviceFp = current.fp;
              needUpdate = true;
            }
            if (freshTraitsStr && freshTraitsStr !== (student.deviceTraits || "")) {
              if (traitsOk || uuidOk || fpOk) {
                upd.deviceTraits = freshTraitsStr;
                needUpdate = true;
              }
            }
            if (inDeviceType && !student.deviceType) {
              upd.deviceType = inDeviceType;
              needUpdate = true;
            }
            if (needUpdate) {
              try {
                await db.student.update({ where: { id: student.id }, data: upd });
                if (upd.deviceId) student.deviceId = upd.deviceId;
                if (upd.deviceFp) student.deviceFp = upd.deviceFp;
              } catch (uErr) {
                console.error("Device refresh error:", uErr);
              }
            }
          }
        }
        try {
          var trackedStudent = await db.student.update({
            where: { id: student.id },
            data: { loginCount: { increment: 1 }, lastLogin: /* @__PURE__ */ new Date() }
          });
          student.loginCount = trackedStudent.loginCount;
          student.lastLogin = trackedStudent.lastLogin;
        } catch (tErr1) {
        }
        try {
          await db.studentActivity.create({
            data: { studentId: student.id, action: "login", details: "Login #" + (student.loginCount || "") }
          });
        } catch (tErr2) {
        }
        /* (و152) جلسة الطالب الموقعة: الدخول الناجح بيزرع كوكي HttpOnly موقّع على السيرفر */
        var res = NextResponse.json({ students: [{ ...scrubStudentOut(student), watchedVideoCount: 0 }], total: 1, page: 1, pageSize: 1, totalPages: 1 }, { headers: noStore });
        try {
          var sSecret = await getStudentSessionSecret();
          var sToken = createStudentToken(student.id, sSecret);
          var opts = studentCookieOptions(String(request.headers.get("x-forwarded-proto") || "").indexOf("https") !== -1);
          res.cookies.set({
            name: STUDENT_COOKIE,
            value: sToken,
            httpOnly: true,
            sameSite: "lax",
            secure: !!opts.secure,
            path: "/",
            maxAge: 90 * 24 * 60 * 60
          });
        } catch (eSess) {
        }
        return res;
      } catch (loginErr) {
        console.error("Student login error:", loginErr);
        return NextResponse.json(
          { students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, error: "حدث خطأ مؤقت في السيرفر — جرب تاني بعد لحظات" },
          { status: 500, headers: noStore }
        );
      }
    }
    var listAdmin = await verifyAdminRequest();
    if (!listAdmin) {
      return NextResponse.json(
        { error: "غير مصرح — تسجيل دخول الأدمن مطلوب" },
        { status: 401 }
      );
    }
    var where = {};
    if (grade) where.grade = gradeWhere(grade);
    if (status) where.status = status;
    else where.status = { notIn: ["rejected", "refused"] };
    if (keyword) {
      where.OR = [
        { name: { contains: keyword } },
        { phone: { contains: keyword } }
      ];
    }
    var [students, total] = await Promise.all([
      db.student.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { activities: true } } }
      }),
      db.student.count({ where })
    ]);
    var allStudentIds = students.map(function(s) {
      return s.id;
    });
    var watchedVideos = allStudentIds.length > 0 ? await db.studentActivity.groupBy({
      by: ["studentId"],
      where: { studentId: { in: allStudentIds }, action: "watched_video" },
      _count: { id: true }
    }) : [];
    var watchMap = {};
    for (var w = 0; w < watchedVideos.length; w++) {
      watchMap[watchedVideos[w].studentId] = watchedVideos[w]._count.id;
    }
    var blockMap = {};
    if (allStudentIds.length > 0) {
      try {
        var recentBlocks = await db.studentActivity.findMany({
          where: { studentId: { in: allStudentIds }, action: "device_blocked" },
          orderBy: { createdAt: "desc" },
          take: 300
        });
        for (var bi = 0; bi < recentBlocks.length; bi++) {
          var bStu = recentBlocks[bi].studentId;
          if (!blockMap[bStu]) blockMap[bStu] = { details: recentBlocks[bi].details || "", createdAt: recentBlocks[bi].createdAt };
        }
      } catch (bkErr) {
      }
    }
    /* (و156 خزنة كلمات السر) بطلب المستر الحرفي: «في منصة مستر وائل
       الباسوردات مش ظاهرة، محتاج تظهرها هي كمان» — اللوحة بتعرض كلمة
       السر الصريحة بس للوجة الأدمن: الفك بيحصل هنا سيرفريًا بعد ما جلسة
       الأدمن اتأكدت، والعمود المشفّر عمره ما بيطلع في الرد */
    var studentsWithStats = await Promise.all(students.map(async function(s) {
      var base = scrubStudentOut({ ...s, watchedVideoCount: watchMap[s.id] || 0, lastDeviceBlock: blockMap[s.id] || null });
      var pwOut = await adminPasswordOut(s);
      base.password = pwOut.password;
      base.passwordIsHashed = pwOut.passwordIsHashed;
      return base;
    }));
    return NextResponse.json({
      students: studentsWithStats.map(function(x) {
        return x;
      }),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize)
    });
  } catch (error) {
    console.error("Students fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch students" }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    await ensureStudentSchema();
    var body = await request.json();
    var name = body.name || "";
    var phone = body.phone || "";
    var grade = body.grade || "";
    /* التحصين v3 (mass-assignment): الحالة بتتقرر من إعدادات المنصة على
       السيرفر بس — أي status مجايي من العميل بيتاهمل تمامًا، عشان
       مفيش حد يقدر يعمل حساب معتمد من عنده */
    var status = "";
    var autoApproved = false;
    try {
      var autoRows = await db.$queryRawUnsafe("SELECT value FROM SiteConfig WHERE key = 'student_auto_approve' LIMIT 1");
      var autoOn = !(autoRows && autoRows.length && String(autoRows[0] && autoRows[0].value) === "0");
      status = autoOn ? "approved" : "pending";
    } catch (eCfg) {
      status = "approved";
    }
    autoApproved = status === "approved";
    var parentName = body.parentName || body.fatherName || "";
    var parentPhone = body.parentPhone || body.motherPhone || "";
    var password = body.password || "";
    var rawDeviceId = typeof body.deviceId === "string" ? body.deviceId : "";
    var deviceId = ["null", "undefined", "dev_null", "none"].indexOf(rawDeviceId) !== -1 ? "" : rawDeviceId;
    var deviceFp = "";
    var deviceTraits = typeof body.deviceTraits === "string" && body.deviceTraits.length <= 4e3 ? body.deviceTraits : "";
    var deviceType = pickDeviceType(body.deviceType);
    var creationDeviceId = deviceId.indexOf("dev_") === 0 ? deviceId : "";
    var creationDeviceFp = "";
    if (Array.isArray(body.deviceIds)) {
      for (var di = 0; di < body.deviceIds.length; di++) {
        var cand = body.deviceIds[di];
        if (typeof cand !== "string" || !cand || ["null", "undefined", "dev_null", "none"].indexOf(cand) !== -1) continue;
        if (!deviceId && cand.indexOf("dev_") === 0) deviceId = cand;
        if (!deviceFp && (cand.indexOf("dv3_") === 0 || cand.indexOf("dv2_") === 0)) deviceFp = cand;
        if (!creationDeviceId && cand.indexOf("dev_") === 0) creationDeviceId = cand;
        if (!creationDeviceFp && (cand.indexOf("dv3_") === 0 || cand.indexOf("dv2_") === 0)) creationDeviceFp = cand;
      }
    }
    if (!deviceId && deviceFp) deviceId = deviceFp;
    if (!name || !phone || !grade) {
      return NextResponse.json({ error: "الاسم ورقم الهاتف والصف مطلوبين" }, { status: 400 });
    }
    try {
      var dup = await db.student.findFirst({ where: { phone }, select: { id: true, status: true } });
      if (dup) {
        var dupSt = String(dup.status || "");
        if (dupSt === "rejected" || dupSt === "refused") {
          return NextResponse.json(
            { error: "❌ Your account has been rejected from the platform. If you have any questions, contact the teacher" },
            { status: 403 }
          );
        }
        return NextResponse.json(
          { error: "⚠️ الرقم ده متسجل قبل كده في المنصة — لو الحساب ده بتاعك اعمل تسجيل دخول عادي بالرقم وكلمة السر، ولو نسيت كلمة السر أو قابلتك أي مشكلة اكتبها في قسم الشكاوي" },
          { status: 409 }
        );
      }
    } catch (dupErr) {
      console.error("Duplicate phone pre-check error:", dupErr);
    }
    var student = null;
    try {
      student = await db.student.create({
        data: {
          name,
          phone,
          /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
          grade: storeGrade(grade),
          status,
          parentName,
          parentPhone,
          /* (و156 خزنة كلمات السر) حاش bcrypt للمقارنة + نسخة AES للعرض
             للأدمن بس — بتظهر للمستر زي ما الطالب كتبها بالظبط،
             ومفيش نص صريح في القاعدة يقدر أي هكر يقراه */
          password: hashPassword(password),
          passwordEnc: await encPw(storePassword(password)),
          deviceId,
          deviceFp,
          deviceTraits,
          deviceType,
          creationDeviceId,
          creationDeviceFp
        }
      });
    } catch (cErr) {
      var cMsg = String(cErr && (cErr.message || "") || "");
      if (cErr && cErr.code === "P2002" || cMsg.indexOf("UNIQUE constraint failed: Student.phone") !== -1) {
        return NextResponse.json(
          { error: "⚠️ الرقم ده متسجل قبل كده في المنصة — لو الحساب ده بتاعك اعمل تسجيل دخول عادي بالرقم وكلمة السر، ولو نسيت كلمة السر أو قابلتك أي مشكلة اكتبها في قسم الشكاوي" },
          { status: 409 }
        );
      }
      throw cErr;
    }
    try {
      await db.studentActivity.create({
        data: { studentId: student.id, action: "registered", details: "Registered as " + grade + (autoApproved ? " — قبول تلقائي فوري" : " — في انتظار المراجعة") }
      });
    } catch (_) {
    }
    getSessionSecret().then(function(internalKey) {
      return fetch((process.env.NEXT_PUBLIC_BASE_URL || "") + "/api/notify-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentName: name, studentPhone: phone, studentGrade: grade, parentName, parentPhone, internalKey })
      });
    }).catch(function() {
    });
    return NextResponse.json({ message: "Student created", student: scrubStudentOut(student) }, { status: 201 });
  } catch (error) {
    console.error("Student create error:", error);
    return NextResponse.json({ error: "Failed to create student: " + (error.message || "Unknown error") }, { status: 500 });
  }
}
