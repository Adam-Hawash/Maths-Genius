import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { pruneStudentActivity, ACTIVITY_KEEP } from "@/lib/auto-clean";
import { verifyAdminRequest } from "@/lib/admin-session";
import { isOwnedStudent } from "@/lib/ownership";
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const studentId = searchParams.get("studentId");
    const action = searchParams.get("action");
    const pageSize = Math.min(parseInt(searchParams.get("pageSize") || "20") || 20, ACTIVITY_KEEP);
    if (!studentId) {
      var admGate = await verifyAdminRequest();
      if (!admGate) {
        return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
      }
    }
    /* التحصين v3 (الملكية): سجل نشاط الطالب بيانات خاصة — بملكية مؤكدة */
    if (studentId) {
      var ownedAct = false;
      try {
        ownedAct = await isOwnedStudent(studentId, searchParams.get("phone") || "");
      } catch (eO) {
        ownedAct = false;
      }
      if (!ownedAct) {
        return NextResponse.json(
          { error: "غير مصرح — تأكد إنك بتفتح بياناتك بنفسك" },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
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
    return NextResponse.json({ activities }, { headers: { "Cache-Control": "no-store" } });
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
