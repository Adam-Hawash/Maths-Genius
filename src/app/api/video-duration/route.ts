import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureVideoTable } from "@/lib/video-guard-server";
import { verifyAdminRequest } from "@/lib/admin-session";
import { verifyStudentRequest } from "@/lib/student-session";
export const dynamic = "force-dynamic";
export async function POST(request) {
  try {
    /* التحصين v3: الكتابة من داخل المنصة فقط — جلسة طالب موقعة أو أدمن
       (المشغّل بيبعت المدة أول تشغيل). من غير جلسة → 401. */
    var whoD = "";
    try {
      whoD = await verifyStudentRequest();
    } catch (eS) {
      whoD = "";
    }
    if (!whoD) {
      try {
        whoD = await verifyAdminRequest();
      } catch (eA) {
        whoD = "";
      }
    }
    if (!whoD) {
      return NextResponse.json({ ok: false, error: "غير مصرح" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    await ensureVideoTable();
    const body = await request.json().catch(function() {
      return null;
    });
    const videoId = String(body && body.videoId || "").trim();
    const durationSec = Math.round(Number(body && body.durationSec || 0));
    if (!videoId || !isFinite(durationSec) || durationSec < 5 || durationSec > 36e3) {
      return NextResponse.json({ ok: false, error: "بيانات ناقصة أو مدة غير منطقية" }, { status: 400 });
    }
    const r = await db.video.updateMany({
      where: { id: videoId, durationSec: { lt: durationSec } },
      data: { durationSec }
    });
    return NextResponse.json({ ok: true, updated: r.count });
  } catch (e) {
    console.error("video-duration POST error:", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
