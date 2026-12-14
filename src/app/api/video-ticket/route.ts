import { NextResponse } from "next/server";
import crypto from "crypto";
import { db } from "@/lib/db";
import { computePlayback, ensurePlayTicketTable, checkSequentialUnlock } from "@/lib/video-guard-server";
import { verifyStudentRequest, verifyAdminRequest } from "@/lib/student-session";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
export const dynamic = "force-dynamic";
const TICKET_TTL_MS = 120 * 1e3;
async function createTicketSafe(videoId, studentId) {
  const ticket = crypto.randomBytes(24).toString("hex");
  try {
    await db.playTicket.create({
      data: { id: ticket, videoId, studentId, expiresAt: new Date(Date.now() + TICKET_TTL_MS) }
    });
  } catch (createErr) {
    const msg = String(createErr && (createErr.message || createErr));
    const isMissingTable = msg.indexOf("does not exist") !== -1 || msg.indexOf("no such table") !== -1;
    if (!isMissingTable) throw createErr;
    await ensurePlayTicketTable(true);
    await db.playTicket.create({
      data: { id: ticket, videoId, studentId, expiresAt: new Date(Date.now() + TICKET_TTL_MS) }
    });
  }
  return ticket;
}
export async function GET(request) {
  try {
    await ensurePlayTicketTable();
    /* تحديد المعدّل: 30 تذكرة/دقيقة لكل IP — التشغيل الطبيعي ما يوصلهاش */
    var tlBlocked = rateLimitRequest(request, {
      key: "video-ticket:ip:" + clientIp(request),
      limit: 30,
      message: "طلبات كتيرة — استنى دقيقة"
    });
    if (tlBlocked) return tlBlocked;
    const { searchParams } = new URL(request.url);
    const videoId = searchParams.get("videoId") || "";
    const galleryId = searchParams.get("galleryId") || "";
    /* التحصين v3 (برومبت الأمن الحرفي): هوية الطالب من الجلسة الموقعة —
       مش من الـ query. الأدمن بجلسة موقعة يشوف أي فيديو. */
    var studentId = "";
    var adminSess = false;
    try {
      adminSess = !!(await verifyAdminRequest());
    } catch (eA) {
      adminSess = false;
    }
    if (!adminSess) {
      studentId = await verifyStudentRequest();
    }
    if (galleryId) {
      try {
        const g = await db.galleryImage.findUnique({ where: { id: galleryId } });
        if (!g || !g.videoUrl) return NextResponse.json({ error: "الفيديو غير موجود" }, { status: 404 });
      } catch (e) {
        return NextResponse.json({ error: "الفيديو غير موجود" }, { status: 404 });
      }
      try {
        await db.playTicket.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 10 * 60 * 1e3) } } });
      } catch {
      }
      const galTicket = await createTicketSafe("gal_" + galleryId, "");
      return NextResponse.json({ ok: true, ticket: galTicket });
    }
    if (!videoId) return NextResponse.json({ error: "videoId مطلوب" }, { status: 400 });
    await ensurePlayTicketTable();
    let authorized = false;
    if (adminSess) {
      authorized = true;
    } else if (studentId) {
      const result = await computePlayback(videoId, studentId);
      if (result.ok) {
        const seq = await checkSequentialUnlock(videoId, studentId);
        if (!seq.ok) return NextResponse.json({ error: seq.reason }, { status: seq.code || 423 });
        authorized = true;
      } else return NextResponse.json({ error: result.reason }, { status: result.code });
    } else {
      /* مفيش جلسة: الفيديو المجاني يتشغل، المدفوع يطلب تسجيل دخول حقيقي */
      const result = await computePlayback(videoId, null);
      if (result.ok) {
        authorized = true;
      } else return NextResponse.json({ error: result.reason }, { status: result.code });
    }
    if (!authorized) return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    try {
      await db.playTicket.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 10 * 60 * 1e3) } } });
    } catch {
    }
    const ticket = await createTicketSafe(videoId, studentId || "");
    return NextResponse.json({ ok: true, ticket });
  } catch (error) {
    console.error("video-ticket error:", error);
    return NextResponse.json({ error: "خطأ في السيرفر" }, { status: 500 });
  }
}
