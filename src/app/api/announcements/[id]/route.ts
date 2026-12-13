import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeGrade } from "@/lib/grade-names";
import { verifyAdminRequest } from "@/lib/admin-session";
export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const announcement = await db.announcement.findUnique({ where: { id } });
    if (!announcement) {
      return NextResponse.json({ error: "الإعلان غير موجود" }, { status: 404 });
    }
    return NextResponse.json({ announcement });
  } catch (error) {
    console.error("فشل جلب الإعلان:", error);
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
    const { title, content, grade } = body;
    const existing = await db.announcement.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الإعلان غير موجود" }, { status: 404 });
    }
    const announcement = await db.announcement.update({
      where: { id },
      data: {
        ...title && { title },
        ...content && { content },
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        ...grade && { grade: storeGrade(grade) }
      }
    });
    return NextResponse.json({ message: "تم تحديث الإعلان بنجاح", announcement });
  } catch (error) {
    console.error("تحديث الإعلانفشل:", error);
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
    const existing = await db.announcement.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الإعلان غير موجود" }, { status: 404 });
    }
    await db.announcement.delete({ where: { id } });
    return NextResponse.json({ message: "تم حذف الإعلان بنجاح" });
  } catch (error) {
    console.error("حذف الإعلانفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
