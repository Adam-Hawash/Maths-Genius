import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeGrade } from "@/lib/grade-names";
import { verifyAdminRequest } from "@/lib/admin-session";
export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const discussion = await db.discussion.findUnique({ where: { id } });
    if (!discussion) {
      return NextResponse.json({ error: "المناقشة غير موجودة" }, { status: 404 });
    }
    return NextResponse.json({ discussion });
  } catch (error) {
    console.error("فشل جلب المناقشة:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function PUT(request, { params }) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json();
    const { studentName, grade, content } = body;
    const existing = await db.discussion.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "المناقشة غير موجودة" }, { status: 404 });
    }
    const discussion = await db.discussion.update({
      where: { id },
      data: {
        ...studentName && { studentName },
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        ...grade && { grade: storeGrade(grade) },
        ...content && { content }
      }
    });
    return NextResponse.json({ message: "تم تحديث المناقشة بنجاح", discussion });
  } catch (error) {
    console.error("تحديث المناقشةفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function DELETE(_request, { params }) {
  try {
    var admGate2 = await verifyAdminRequest();
    if (!admGate2) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { id } = await params;
    const existing = await db.discussion.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "المناقشة غير موجودة" }, { status: 404 });
    }
    await db.discussion.delete({ where: { id } });
    return NextResponse.json({ message: "تم حذف المناقشة بنجاح" });
  } catch (error) {
    console.error("حذف المناقشةفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
