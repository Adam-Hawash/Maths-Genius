import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { pruneStudentActivity, ACTIVITY_KEEP } from "@/lib/auto-clean";
import { verifyAdminRequest } from "@/lib/admin-session";
import { verifyStudentRequest } from "@/lib/student-session";
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    /* التحصين v3: سجل نشاط الطالب = نشاطه هو بس — الهوية من الجلسة الموقعة */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eSess) {
      sessStudent = "";
    }
    var urlStudentId = searchParams.get("studentId");
    if (sessStudent && urlStudentId && String(urlStudentId) !== String(sessStudent)) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (!sessStudent && urlStudentId) {
      return NextResponse.json({ error: "سجل الدخول الأول" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    const studentId = sessStudent || urlStudentId;
    const action = searchParams.get("action");
    const pageSize = Math.min(parseInt(searchParams.get("pageSize") || "20") || 20, ACTIVITY_KEEP);
    if (!studentId) {
      var admGate = await verifyAdminRequest();
      if (!admGate) {
        return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
      }
    }
    const where = {};
    if (studentId) where.studentId = studentId;
    if (action) where.action = action;
    const activities = await db.studentActivity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: pageSize,
      include: { student: { select: { name: true, grade: true, phone: true, status: true } } }
    });
    return NextResponse.json({ activities });
  } catch (error) {
    console.error("Activities fetch error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    const body = await request.json();
    const { studentId, action, details } = body;
    if (!studentId || !action) {
      return NextResponse.json({ error: "studentId and action are required" }, { status: 400 });
    }
    const activity = await db.studentActivity.create({
      data: { studentId, action, details: details || "" }
    });
    try {
      await pruneStudentActivity();
    } catch (e) {
    }
    return NextResponse.json({ activity }, { status: 201 });
  } catch (error) {
    console.error("Activity create error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
