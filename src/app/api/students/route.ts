import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { verifyAdminRequest, getSessionSecret } from "@/lib/admin-session";
import { createStudentSessionToken, requestIsHttps, STUDENT_COOKIE, STUDENT_SESSION_DAYS } from "@/lib/student-session";
import { makeLibsqlClient, ensureSchema } from "@/lib/ensure-schema";
import { gradeWhere, storeGrade } from "@/lib/grade-names";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { passwordMatches, hashPassword, looksHashed } from "@/lib/student-auth";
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
    if (phone && searchParams.has("password")) {
      /* التحصين v3 (برومبت الأمن الحرفي): مفيش كلمة سر في الـ URL —
         تسجيل الدخول انتقل لـ POST /api/students/login (الباسورد في
         جسم الطلب مش في العنوان عشان ما يظهرش في الـ logs ولا تاريخ
         المتصفح). العميل القديم بياخد رسالة واضحة يحدّث بيها الصفحة. */
      return NextResponse.json(
        { students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, upgrade: true, error: "حدّث الصفحة (سحب لتحديث) وسجل دخول تاني عادي" },
        { status: 410, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (phone) {
      /* البحث بالرقم من غير كلمة سر = للأدمن بس (عبر جلسة موقعة) */
      var listAdminPhone = await verifyAdminRequest();
      if (!listAdminPhone) {
        return NextResponse.json({ error: "غير مصرح" }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }
      var password = "";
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
        /* البحث بالرقم للأدمن فقط — يرجع الطالب من غير كلمة السر
           (scrubStudentOut بيشيل الباسورد وبيانات الجهاز) */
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
          return NextResponse.json({ students: [], total: 0, page: 1, pageSize: 1, totalPages: 0, reason: "not_found" }, { status: 404, headers: noStore });
        }
        return NextResponse.json({ students: [{ ...scrubStudentOut(student), watchedVideoCount: 0 }], total: 1, page: 1, pageSize: 1, totalPages: 1 }, { headers: noStore });
      } catch (loginErr) {
        console.error("Student lookup by phone error:", loginErr);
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
    var studentsWithStats = students.map(function(s) {
      return { ...s, watchedVideoCount: watchMap[s.id] || 0, lastDeviceBlock: blockMap[s.id] || null };
    });
    return NextResponse.json({
      students: studentsWithStats.map(function(x) {
        return scrubStudentOut(x);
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
    /* التحصين v3: 5 تسجيلات/10 دقائق لكل IP — ضد حشو الحسابات */
    var regBlocked = rateLimitRequest(request, {
      key: "stu-reg:ip:" + clientIp(request),
      limit: 5,
      windowMs: 10 * 60 * 1000,
      message: "محاولات تسجيل كتيرة — استنى شوية وجرّب تاني"
    });
    if (regBlocked) return regBlocked;
    await ensureStudentSchema();
    var body = await request.json();
    var name = body.name || "";
    var phone = body.phone || "";
    var grade = body.grade || "";
    /* التحصين v3 (برومبت الأمن الحرفي): الطالب ما يقدرش يختار حالة
       حسابه بنفسه — الحالة يتحددها السيرفر من إعدادات المنصة فقط.
       أي status جاي من العميل بيتتجاهل نهائيًا. */
    var status = "";
    var autoApproved = false;
    if (!status) {
      try {
        var autoRows = await db.$queryRawUnsafe("SELECT value FROM SiteConfig WHERE key = 'student_auto_approve' LIMIT 1");
        var autoOn = !(autoRows && autoRows.length && String(autoRows[0] && autoRows[0].value) === "0");
        status = autoOn ? "approved" : "pending";
      } catch (eCfg) {
        status = "approved";
      }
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
    if (!password || String(password).length < 4) {
      return NextResponse.json({ error: "كلمة السر مطلوبة (4 أحرف على الأقل)" }, { status: 400 });
    }
    var student = null;
    try {
      student = await db.student.create({
        data: {
          /* التحصين v3: قائمة حقول صريحة فقط — مفيش mass-assignment
             (مفيش status/role/isPaidAccess/groupId جايين من العميل)،
             وكلمة السر تتخزن بكريبت من أول لحظة (مش نص عادي). */
          name,
          phone,
          /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
          grade: storeGrade(grade),
          status,
          parentName,
          parentPhone,
          password: hashPassword(password),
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
    /* جلسة الطالب الموقعة فور التسجيل — لو القبول تلقائي يبدأ منصة شغالة
       من غير خطوة دخول تانية؛ لو في انتظار المراجعة الجلسة بتنفع للتنبيهات بس */
    try {
      var sessToken = await createStudentSessionToken(student.id);
      var httpsOn = requestIsHttps(request);
      var regRes = NextResponse.json({ message: "Student created", student: scrubStudentOut(student) }, { status: 201 });
      regRes.cookies.set({
        name: STUDENT_COOKIE,
        value: sessToken,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: STUDENT_SESSION_DAYS * 24 * 60 * 60,
        secure: httpsOn
      });
      return regRes;
    } catch (eSess) {
      return NextResponse.json({ message: "Student created", student: scrubStudentOut(student) }, { status: 201 });
    }
  } catch (error) {
    console.error("Student create error:", error);
    return NextResponse.json({ error: "Failed to create student: " + (error.message || "Unknown error") }, { status: 500 });
  }
}
