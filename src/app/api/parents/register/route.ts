import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { ensureParentStudentTable, linkParentStudent } from "@/lib/parent-students";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { passwordMatches, hashPassword } from "@/lib/student-auth";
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
    /* التحصين v2: إنشاء حساب ولي أمر — 10 طلبات/دقيقة لكل IP */
    var regBlocked = rateLimitRequest(request, {
      key: "parent-reg:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتيرة أوي — استنى دقيقة وجرّب تاني"
    });
    if (regBlocked) return regBlocked;
    var body = null;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "البيانات ناقصة — اكتب البيانات كلها وجرّب تاني" }, { status: 400 });
    }
    var studentName = String(body.studentName || "").trim();
    var studentPhone = String(body.studentPhone || "").trim();
    var studentPassword = String(body.studentPassword || "");
    var parentPhone = String(body.parentPhone || "").trim();
    var parentPassword = String(body.parentPassword || "");
    var parentPassword2 = String(body.parentPassword2 || "");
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
    var normPwd = function(v) {
      var t = String(v || "");
      t = t.replace(/[٠-٩]/g, function(d) {
        return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
      });
      t = t.replace(/[۰-۹]/g, function(d) {
        return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
      });
      return foldArabic(t.replace(/\s+/g, "")).trim().toLowerCase();
    };
    var normName = function(v) {
      return foldArabic(String(v || "").replace(/\s+/g, " ").trim().toLowerCase());
    };
    if (!studentName) {
      return NextResponse.json({ error: "اكتب اسم ابنك زي ما هو متسجل في المنصة" }, { status: 400 });
    }
    if (!studentPhone || !parentPhone) {
      return NextResponse.json({ error: "لازم تكتب رقم تليفون ابنك ورقم تليفونك الشخصي" }, { status: 400 });
    }
    if (!parentPassword || parentPassword.length < 4) {
      return NextResponse.json({ error: "باسوردك الشخصي لازم يكون 4 أحرف على الأقل" }, { status: 400 });
    }
    if (parentPassword2 && normPwd(parentPassword) !== normPwd(parentPassword2)) {
      return NextResponse.json({ error: "تأكيد الباسورد مش مطابق — اكتب نفس الباسورد مرتين" }, { status: 400 });
    }
    var parentPhoneNorm = normPhone(parentPhone);
    var studentPhoneNorm = normPhone(studentPhone);
    if (!studentPhoneNorm || !parentPhoneNorm) {
      return NextResponse.json({ error: "أرقام التليفون لازم تكون أرقام صحيحة" }, { status: 400 });
    }
    try {
      await ensureParentTable();
    } catch (eDdl) {
    }
    var matchStudent = async function(name, phone, password) {
      var phoneNorm = normPhone(phone);
      if (!phoneNorm) return { err: "أرقام التليفون لازم تكون أرقام صحيحة", field: "studentPhone" };
      var digits = String(phone || "").replace(/[^0-9]/g, "");
      var variants = [];
      var pushV = function(v) {
        if (v && variants.indexOf(v) === -1) variants.push(v);
      };
      pushV(phoneNorm);
      if (digits.length === 12 && digits.indexOf("20") === 0) pushV("0" + digits.slice(2));
      if (phoneNorm.length === 11 && phoneNorm.indexOf("0") === 0) pushV("20" + phoneNorm.slice(1));
      pushV(digits);
      var cands = [];
      var load = function() {
        return db.student.findMany({ where: { phone: { in: variants } } });
      };
      try {
        cands = await safeWrite(load);
      } catch (e1) {
        try {
          cands = await load();
        } catch (e2) {
          cands = [];
        }
      }
      if (!cands || !cands.length) return { err: "مفيش طالب مسجل بالرقم ده في المنصة — اتأكد إنك كاتب رقم تليفون ابنك الصح (نفس الرقم اللي اتسجل بيه)", field: "studentPhone" };
      var typed = normName(name);
      var nameHit = function(s) {
        var stored = normName(s.name);
        return stored === typed || typed.length >= 4 && stored.indexOf(typed) !== -1;
      };
      var nameHitButWrongPwd2 = false;
      var anyParentPhoneStored2 = false;
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (!nameHit(c)) continue;
        if (!password || !passwordMatches(c.password, password)) {
          nameHitButWrongPwd2 = true;
          continue;
        }
        var cPar = normPhone(String(c.parentPhone || ""));
        if (!cPar) continue;
        anyParentPhoneStored2 = true;
        if (cPar !== parentPhoneNorm) continue;
        return { student: c };
      }
      var anyName = false;
      for (var j = 0; j < cands.length; j++) {
        if (nameHit(cands[j])) {
          anyName = true;
          break;
        }
      }
      if (!anyName) return { err: "الاسم مش مطابق لحساب الطالب المسجل بالرقم ده — اكتب اسم ابنك زي ما هو متسجل في المنصة بالظبط", field: "studentName" };
      if (nameHitButWrongPwd2) return { err: "باسورد الطالب غلط — اكتب نفس الباسورد اللي ابنك بيدخل بيه في المنصة (اتأكد إنه هو نفسه اللي ابنك بيدخل بيه دلوقتي)", field: "studentPassword" };
      if (!anyParentPhoneStored2) return { err: "حساب ابنك مش مسجل عليه رقم ولي أمر — كلمني أظبطه الأول", field: "parentPhone" };
      return { err: "رقمك الشخصي مش هو المسجل على حساب ابنك في المنصة — لازم نفس الرقم اللي اتسجل بيه وقت ما ابنك عمل حسابه", field: "parentPhone" };
    };
    var extraStudents = [];
    if (Array.isArray(body.extraStudents)) {
      if (body.extraStudents.length > 5) {
        return NextResponse.json({ error: "الحد الأقصى 6 طلاب في الحساب الواحد" }, { status: 400 });
      }
      var extrasIn = body.extraStudents.slice(0, 5);
      var seenPhones = [studentPhoneNorm];
      for (var ex = 0; ex < extrasIn.length; ex++) {
        var exName = String((extrasIn[ex] || {}).studentName || "").trim();
        var exPhone = String((extrasIn[ex] || {}).studentPhone || "").trim();
        var exPwd = String((extrasIn[ex] || {}).studentPassword || "");
        var label = "الطالب رقم " + (ex + 2);
        if (!exName || !exPhone || !exPwd) {
          return NextResponse.json({ error: label + ": اكتب اسمه ورقم تليفونه وباسورده كاملين" }, { status: 400 });
        }
        var exNorm = normPhone(exPhone);
        if (seenPhones.indexOf(exNorm) !== -1) {
          return NextResponse.json({ error: label + ": الرقم ده مكتوب قبل كده في نفس الطلب — كل ابن له رقم مختلف" }, { status: 400 });
        }
        seenPhones.push(exNorm);
        var matched = await matchStudent(exName, exPhone, exPwd);
        if (matched.err) {
          return NextResponse.json({ error: label + ": " + matched.err }, { status: 400 });
        }
        extraStudents.push(matched.student);
      }
    }
    var digitsOnly = studentPhone.replace(/[^0-9]/g, "");
    var phoneVariants = [];
    var pushVariant = function(v) {
      if (v && phoneVariants.indexOf(v) === -1) phoneVariants.push(v);
    };
    pushVariant(studentPhoneNorm);
    if (digitsOnly.length === 12 && digitsOnly.indexOf("20") === 0) pushVariant("0" + digitsOnly.slice(2));
    if (studentPhoneNorm.length === 11 && studentPhoneNorm.indexOf("0") === 0) pushVariant("20" + studentPhoneNorm.slice(1));
    pushVariant(digitsOnly);
    var candidates = [];
    var loadCandidates = function() {
      return db.student.findMany({ where: { phone: { in: phoneVariants } } });
    };
    try {
      candidates = await safeWrite(loadCandidates);
    } catch (e1) {
      try {
        candidates = await loadCandidates();
      } catch (e2) {
        candidates = [];
      }
    }
    if (!candidates || !candidates.length) {
      return NextResponse.json(
        { error: "مفيش طالب مسجل بالرقم ده في المنصة — اتأكد إنك كاتب رقم تليفون ابنك الصح (نفس الرقم اللي اتسجل بيه)", field: "studentPhone" },
        { status: 404 }
      );
    }
    var typedName = normName(studentName);
    var nameMatch = function(s) {
      var storedName = normName(s.name);
      return storedName === typedName || typedName.length >= 4 && storedName.indexOf(typedName) !== -1;
    };
    var pwdMatch = function(s) {
      return !!studentPassword && passwordMatches(s.password, studentPassword);
    };
    var student = null;
    var nameHitButWrongPwd = false;
    var anyParentPhoneStored = false;
    for (var ci = 0; ci < candidates.length; ci++) {
      var cand = candidates[ci];
      if (!nameMatch(cand)) continue;
      if (!pwdMatch(cand)) {
        nameHitButWrongPwd = true;
        continue;
      }
      var candParentPhone = normPhone(String(cand.parentPhone || ""));
      if (!candParentPhone) {
        continue;
      }
      anyParentPhoneStored = true;
      if (candParentPhone !== parentPhoneNorm) {
        continue;
      }
      student = cand;
      break;
    }
    if (!student) {
      var anyNameMatch = false;
      for (var ai = 0; ai < candidates.length; ai++) {
        if (nameMatch(candidates[ai])) {
          anyNameMatch = true;
          break;
        }
      }
      if (!anyNameMatch) {
        return NextResponse.json(
          { error: "الاسم مش مطابق لحساب الطالب المسجل بالرقم ده — اكتب اسم ابنك زي ما هو متسجل في المنصة بالظبط", field: "studentName" },
          { status: 400 }
        );
      }
      if (nameHitButWrongPwd) {
        return NextResponse.json(
          { error: "باسورد الطالب غلط — اكتب نفس الباسورد اللي ابنك بيدخل بيه في المنصة (اتأكد إنه هو نفسه اللي ابنك بيدخل بيه دلوقتي)", field: "studentPassword" },
          { status: 400 }
        );
      }
      if (!anyParentPhoneStored) {
        return NextResponse.json(
          { error: "حساب ابنك مش مسجل عليه رقم ولي أمر — كلمني أظبطه الأول", field: "parentPhone" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: "رقمك الشخصي مش هو المسجل على حساب ابنك في المنصة — لازم نفس الرقم اللي اتسجل بيه وقت ما ابنك عمل حسابه", field: "parentPhone" },
        { status: 400 }
      );
    }
    var existing = null;
    try {
      existing = await db.parent.findFirst({ where: { phone: parentPhoneNorm } });
    } catch (ep) {
    }
    if (existing) {
      return NextResponse.json(
        { error: "انت مسجل قبل كده كولي أمر — سجل دخولك عادي برقمك وباسوردك" },
        { status: 409 }
      );
    }
    var asStudent = null;
    try {
      asStudent = await db.student.findFirst({ where: { phone: parentPhoneNorm } });
    } catch (es) {
    }
    if (asStudent) {
      return NextResponse.json(
        { error: "الرقم ده متسجل كرقم طالب — لازم تليفونك الشخصي يكون مختلف عن تليفون ابنك" },
        { status: 409 }
      );
    }
    try {
      await db.$executeRawUnsafe("SELECT 1 FROM Parent LIMIT 1");
    } catch (eTbl) {
      try {
        parentDdlDone = null;
        await ensureParentTable();
      } catch (eDdl2) {
      }
    }
    var parentNameDefault = String(student.parentName || "").trim() || "ولي أمر " + String(student.name || "").split(" ")[0];
    var created = null;
    try {
      created = await safeWrite(function() {
        return db.parent.create({
          data: {
            name: parentNameDefault,
            phone: parentPhoneNorm,
            /* التحصين v2: باسورد ولي الأمر بيتخزّن hash من أول مرة
              (متطبّق عليه foldArabic عشان يفضل متوافق مع تطبيع الدخول) */
            password: hashPassword(foldArabic(parentPassword)),
            studentId: student.id
          }
        });
      });
    } catch (cErr) {
      console.error("Parent create error:", cErr);
      return NextResponse.json({ error: "حصلت مشكلة في إنشاء الحساب — جرّب تاني بعد لحظات" }, { status: 500 });
    }
    var linkedExtra = 0;
    try {
      await ensureParentStudentTable();
      for (var li = 0; li < extraStudents.length; li++) {
        try {
          await linkParentStudent(created.id, String(extraStudents[li].id));
          linkedExtra++;
        } catch (eLink) {
          console.error("Parent register extra link error (ignored):", eLink);
        }
      }
    } catch (eT) {
    }
    return NextResponse.json({
      success: true,
      parent: {
        id: created.id,
        name: created.name,
        phone: created.phone,
        studentId: created.studentId,
        student: { id: student.id, name: student.name, grade: student.grade, status: student.status, isPaidAccess: !!student.isPaidAccess }
      },
      linkedExtraStudents: linkedExtra
    });
  } catch (err) {
    console.error("Parent register error:", err);
    return NextResponse.json({ error: "حدث خطأ مؤقت في السيرفر — جرب تاني بعد لحظات" }, { status: 500 });
  }
}
