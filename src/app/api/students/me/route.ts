// @ts-nocheck
/* فحص جلسة الطالب — بواجهة العميل: الكلينت بيستدعيها عند الإقلاع،
   لو الجلسة موقعة صالحة بيرجع الطالب من غير كلمة السر وأي حقول حساسة،
   لو مفيش جلسة → 401 والواجهة تعرض شاشة الدخول. */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyStudentRequest } from "@/lib/student-session";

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

export async function GET() {
  try {
    var sid = await verifyStudentRequest();
    if (!sid) {
      return NextResponse.json(
        { error: "auth_required", code: "student_auth_required" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    var s = await db.student.findUnique({ where: { id: sid } });
    if (!s) {
      return NextResponse.json(
        { error: "auth_required", code: "student_auth_required" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { student: { ...scrubStudentOut(s), watchedVideoCount: 0 } },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    return NextResponse.json({ error: "auth_required", code: "student_auth_required" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
}
