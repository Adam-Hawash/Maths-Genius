import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAdmin, getStudentAnyStatus, computePlayback, safeThumb } from "@/lib/video-guard-server";
import { verifyStudentRequest, verifyAdminRequest } from "@/lib/student-session";
import { collectMediaIds, deleteMediaByIds } from "@/lib/media-cleanup";
export const dynamic = "force-dynamic";
export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const video = await db.video.findUnique({ where: { id } });
    if (!video) {
      return NextResponse.json({ error: "الفيديو غير موجود" }, { status: 404 });
    }
    /* التحصين v3 (برومبت الأمن الحرفي): استحقاق الفيديو المدفوع بيتحسب
       من حساب الطالب الحقيقي المرتبط بالجلسة — مش من studentId في الـ query */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eS) {
      sessStudent = "";
    }
    var admin = false;
    try {
      admin = !!(await verifyAdminRequest());
    } catch (eA) {
      admin = false;
    }
    if (!admin) admin = !!(await isAdmin(searchParams.get("adminId")));
    const studentId = admin ? searchParams.get("studentId") : sessStudent;
    const student = admin ? null : (sessStudent ? await getStudentAnyStatus(sessStudent) : null);
    if (!admin && !student) {
      const isFree = !video.price || Number(video.price) <= 0;
      if (!isFree) {
        return NextResponse.json({ error: "الفيديو غير متاح" }, { status: 404 });
      }
    }
    let isUnlocked = Number(video.price || 0) <= 0;
    if (studentId && !isUnlocked) {
      const result = await computePlayback(id, studentId);
      isUnlocked = result.ok;
    }
    if (admin) {
      return NextResponse.json({ ...video, isUnlocked, isLocked: !isUnlocked });
    }
    return NextResponse.json({
      ...video,
      url: "",
      filePath: "",
      thumb: safeThumb(video),
      isUnlocked,
      isLocked: !isUnlocked
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { adminId } = body;
    if (!await isAdmin(adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    const video = await db.video.update({
      where: { id },
      data: {
        ...body,
        adminId: void 0,
        price: body.price !== void 0 ? Number(body.price) : void 0,
        /* (2026-ص2) ملاحظة المستر — أي تغيير في الملاحظة بيجدد بصمة
           noteUpdatedAt عشان الطلاب اللي شافوها يشوفوها تاني لو اتعدلت */
        noteUpdatedAt: body.note !== void 0 ? body.note && String(body.note).trim() ? /* @__PURE__ */ new Date() : null : void 0
      }
    });
    return NextResponse.json(video);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const adminId = searchParams.get("adminId");
    if (!await isAdmin(adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    try {
      await db.videoAccess.deleteMany({ where: { videoId: id } });
      await db.videoProgress.deleteMany({ where: { videoId: id } });
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM VideoGroupSchedule WHERE videoId = ?", id);
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM MindMap WHERE videoId = ?", id);
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM PlayTicket WHERE videoId = ?", id);
    } catch (e) {
    }
    try {
      var existing = await db.video.findUnique({ where: { id } });
      if (existing) {
        var vidMediaIds = collectMediaIds([existing.filePath, existing.thumbnail, existing.url, existing.nativeEmbed]);
        await deleteMediaByIds(vidMediaIds);
      }
    } catch (e) {
    }
    await db.video.delete({ where: { id } });
    return NextResponse.json({ success: true, message: "تم حذف الفيديو بنجاح" });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
