// @ts-nocheck
/* تسجيل دخول الطالب — التحصين v3 (برومبت الأمن الحرفي):
   الباسورد في جسم POST مش في الـ URL — عشان ما يظهرش في أي logs
   ولا في تاريخ المتصفح. المنطق نفسه القديم بالحرف (ربط الجهاز،
   ترقية الباسورد لبكريبت، تحديد المعدّل) + كوكي جلسة موقعة HttpOnly. */
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { makeLibsqlClient, ensureSchema } from "@/lib/ensure-schema";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { passwordMatches, hashPassword, looksHashed } from "@/lib/student-auth";
import { createStudentSessionToken, studentSessionCookieOptions, requestIsHttps } from "@/lib/student-session";

var schemaReady = null;
function ensureStudentSchema() {
  if (!schemaReady) {
    schemaReady = async function () {
      try {
        var client = makeLibsqlClient();
        if (client) {
          try {
            await ensureSchema(client);
          } finally {
            try {
              await client.close();
            } catch (e2) {}
          }
        }
      } catch (e) {}
      try {
        await db.$executeRawUnsafe("ALTER TABLE Student ADD COLUMN groupId TEXT DEFAULT ''");
      } catch (e) {}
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
  return { uuid: uuids[0] || "", fp: dv3[0] || dv2[0] || "", uuids: uuids, dv3: dv3, dv2: dv2 };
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
function normLoginPhone(v) {
  var t = String(v || "");
  t = t.replace(/[٠-٩]/g, function (d) {
    return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
  });
  t = t.replace(/[۰-۹]/g, function (d) {
    return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  });
  var digits = t.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.indexOf("20") === 0) digits = "0" + digits.slice(2);
  else if (digits.length > 11) digits = digits.slice(digits.length - 11);
  else if (digits.length === 10 && digits.indexOf("1") === 0) digits = "0" + digits;
  return digits;
}

export async function POST(request) {
  try {
    await ensureStudentSchema();
    var noStore = { "Cache-Control": "no-store" };
    var body = {};
    try {
      body = await request.json();
    } catch (eB) {
      return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, error: "طلب غير صالح" }, { status: 400, headers: noStore });
    }
    var phone = String(body.phone || "");
    var password = String(body.password || "");
    if (!phone || !password) {
      return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, error: "الرقم وكلمة السر مطلوبين" }, { status: 400, headers: noStore });
    }
    /* تحديد المعدّل: 10 محاولات/دقيقة لكل IP ولكل رقم — المحاولة 11 ترجّع 429 */
    var loginBlocked = rateLimitRequest(request, {
      key: "stu-login:ip:" + clientIp(request),
      limit: 10,
      message: "محاولات دخول كتير أوي — استنى دقيقة وجرّب تاني",
    });
    if (loginBlocked) return loginBlocked;
    var candidates = [];
    try {
      var rawIds = body.deviceIds;
      if (Array.isArray(rawIds)) {
        for (var ci = 0; ci < rawIds.length; ci++) {
          if (typeof rawIds[ci] === "string" && rawIds[ci] && candidates.indexOf(rawIds[ci]) === -1) candidates.push(rawIds[ci]);
        }
      }
    } catch (e) {}
    var deviceIdParam = String(body.deviceId || "");
    if (deviceIdParam && candidates.indexOf(deviceIdParam) === -1) candidates.unshift(deviceIdParam);
    var current = pickDeviceIds(candidates);
    var phoneVariants = [phone];
    var phoneNorm = normLoginPhone(phone);
    if (phoneNorm && phoneVariants.indexOf(phoneNorm) === -1) phoneVariants.push(phoneNorm);
    if (phoneNorm.length === 11 && phoneNorm.indexOf("0") === 0) {
      var phoneIntl = "20" + phoneNorm.slice(1);
      if (phoneVariants.indexOf(phoneIntl) === -1) phoneVariants.push(phoneIntl);
    }
    try {
      var student = null;
      var findByPhone = function (p) {
        return safeWrite(function () {
          return db.student.findFirst({ where: { phone: p } });
        });
      };
      for (var pvi = 0; pvi < phoneVariants.length; pvi++) {
        student = await findByPhone(phoneVariants[pvi]);
        if (student) break;
      }
      if (!student) {
        return NextResponse.json(
          { students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "not_found" },
          { status: 403, headers: noStore }
        );
      }
      var loginBlockedAcc = rateLimitRequest(request, {
        key: "stu-login:acc:" + phoneNorm,
        limit: 10,
        message: "محاولات دخول كتير أوي على الرقم ده — استنى دقيقة وجرّب تاني",
      });
      if (loginBlockedAcc) return loginBlockedAcc;
      var storedPw = String(student.password || "");
      var pwOk = passwordMatches(storedPw, password);
      if (!password || !pwOk) {
        return NextResponse.json(
          { students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "wrong_password" },
          { status: 403, headers: noStore }
        );
      }
      try {
        if (!looksHashed(storedPw)) {
          await db.student.update({ where: { id: student.id }, data: { password: hashPassword(password) } });
        }
      } catch (ePwUp) {}
      var st = student.status;
      if (st === "rejected" || st === "refused") {
        return NextResponse.json(
          { students: [], deviceBlocked: false, error: "⛔ حسابك اترفض من المنصة — لو عندك استفسار كلم المستر وهو اللي يقدر يرجّع حسابك من لوحة التحكم" },
          { status: 403 }
        );
      }
      if (st === "banned") {
        return NextResponse.json(
          { students: [], deviceBlocked: false, banned: true, error: "⛔ اتقفل الحساب ده من المنصة — كلم المستر عشان يراجع الحالة وهو اللي يقدر يفتحه تاني" },
          { status: 403 }
        );
      }
      var allowAll = !!student.allowAllDevices;
      if (!allowAll) {
        var storedId = cleanId(student.deviceId);
        var storedFp = cleanId(student.deviceFp);
        if (!storedId) storedId = cleanId(student.creationDeviceId);
        if (!storedFp) storedFp = cleanId(student.creationDeviceFp);
        var freshTraits = parseTraitsJson(typeof body.deviceTraits === "string" ? body.deviceTraits : "");
        var freshTraitsStr = freshTraits ? JSON.stringify(freshTraits) : "";
        var storedTraits = parseTraitsJson(student.deviceTraits || "");
        var inDeviceType = pickDeviceType(body.deviceType);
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
                  deviceType: inDeviceType || student.deviceType || "",
                },
              });
              student.deviceId = bindId;
              student.deviceFp = bindFp;
              try {
                await db.studentActivity.create({
                  data: { studentId: student.id, action: "device_bound", details: "الجهاز ده بقى جهاز الحساب — أول تسجيل دخول (نوع الجهاز: " + (inDeviceType || "غير معروف") + ")" },
                });
              } catch (aErr) {}
            } catch (bErr) {
              console.error("Device bind error:", bErr);
            }
          }
        } else if (!uuidOk && !fpOk && !traitsOk) {
          try {
            var blockCount = await db.studentActivity.count({
              where: { studentId: student.id, action: "device_blocked", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1e3) } },
            });
            if (blockCount < 10) {
              await db.studentActivity.create({
                data: {
                  studentId: student.id,
                  action: "device_blocked",
                  details: "محاولة دخول من جهاز تاني (اتمنعت) — نوع الجهاز: " + (inDeviceType || "غير معروف"),
                },
              });
            }
          } catch (bErr2) {}
          return NextResponse.json(
            {
              students: [],
              deviceBlocked: true,
              error: "🚫 الحساب ده مربوط بجهاز تاني — لازم تدخل من الجهاز اللي اتسجلت بيه أول مرة. لو غيرت الجهاز أو حصلت أي مشكلة اكتبها في قسم الشكاوي.",
            },
            { status: 403 }
          );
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
          data: { loginCount: { increment: 1 }, lastLogin: new Date() },
        });
        student.loginCount = trackedStudent.loginCount;
        student.lastLogin = trackedStudent.lastLogin;
      } catch (tErr1) {}
      try {
        await db.studentActivity.create({
          data: { studentId: student.id, action: "login", details: "Login #" + (student.loginCount || "") },
        });
      } catch (tErr2) {}
      var opts = studentSessionCookieOptions(requestIsHttps(request));
      try {
        var token = await createStudentSessionToken(student.id);
        var res = NextResponse.json(
          { students: [{ ...scrubStudentOut(student), watchedVideoCount: 0 }], total: 1, page: 1, pageSize: 1, totalPages: 1, session: true },
          { headers: noStore }
        );
        res.cookies.set({
          name: opts.name,
          value: token,
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: opts.maxAge,
          secure: opts.secure,
        });
        return res;
      } catch (eS) {
        /* لو الكوكي فشل لسبب تقني — الدخول يشتغل عادي والجلسة تتطلب تحديث الصفحة */
        return NextResponse.json(
          { students: [{ ...scrubStudentOut(student), watchedVideoCount: 0 }], total: 1, page: 1, pageSize: 1, totalPages: 1, session: false },
          { headers: noStore }
        );
      }
    } catch (loginErr) {
      console.error("Student login error:", loginErr);
      return NextResponse.json(
        { students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, error: "حدث خطأ مؤقت في السيرفر — جرب تاني بعد لحظات" },
        { status: 500, headers: noStore }
      );
    }
  } catch (error) {
    console.error("Student login fatal:", error);
    return NextResponse.json({ students: [], error: "خطأ في السيرفر" }, { status: 500 });
  }
}
