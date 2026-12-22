import { NextResponse } from "next/server";
import { storeGrade } from "@/lib/grade-names";
import { db } from "@/lib/db";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { cleanStr, normPhone, cleanPassword } from "@/lib/validate";
import { storePassword, hashPassword } from "@/lib/student-auth";
import { encPw } from "@/lib/password-vault";
export const dynamic = "force-dynamic";
export async function POST(req) {
  try {
    /* التحصين v2: إنشاء حساب طالب — 10 طلبات/دقيقة لكل IP + حقول مقيدة */
    var regBlocked = rateLimitRequest(req, {
      key: "stu-reg:ip:" + clientIp(req),
      limit: 10,
      message: "طلبات تسجيل كتيرة أوي — استنى دقيقة وجرّب تاني"
    });
    if (regBlocked) return regBlocked;
    const body = await req.json().catch(() => ({}));
    const name = cleanStr(body.name, { max: 80, min: 2 });
    const phone = normPhone(body.phone);
    const password = cleanPassword(body.password);
    const grade = cleanStr(body.grade, { max: 60 });
    const parentName = cleanStr(body.parentName, { max: 80 });
    const parentPhone = cleanStr(body.parentPhone, { max: 20 });
    if (!name || !phone || !password) {
      return NextResponse.json(
        { error: "الرجاء إدخال الاسم، رقم الهاتف، وكلمة المرور" },
        { status: 400 }
      );
    }
    const cleanPhone = phone;
    const existing = await db.student.findUnique({
      where: { phone: cleanPhone }
    });
    if (existing) {
      return NextResponse.json(
        { error: "رقم الهاتف مسجل مسبقاً، يمكنك تسجيل الدخول مباشرة" },
        { status: 400 }
      );
    }
    const student = await db.student.create({
      data: {
        name: String(name).trim(),
        phone: cleanPhone,
        /* (و156 خزنة كلمات السر) حاش bcrypt للمقارنة + نسخة AES للعرض للأدمن
           بس — بتظهر للمستر زي ما الطالب كتبها بالظبط ومفيش نص صريح في القاعدة */
        password: hashPassword(password),
        passwordEnc: await encPw(storePassword(password)),
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        grade: storeGrade(grade || "تالتة إعدادي"),
        parentName: parentName ? String(parentName).trim() : "",
        parentPhone: parentPhone ? String(parentPhone).trim() : "",
        status: "active",
        isPaidAccess: false,
        loginCount: 1,
        lastLogin: /* @__PURE__ */ new Date()
      }
    });
    return NextResponse.json({
      success: true,
      student: {
        id: student.id,
        name: student.name,
        phone: student.phone,
        grade: student.grade,
        status: student.status,
        isPaidAccess: student.isPaidAccess
      }
    });
  } catch (error) {
    return NextResponse.json(
      { error: error.message || "حدث خطأ أثناء إنشاء الحساب" },
      { status: 500 }
    );
  }
}
