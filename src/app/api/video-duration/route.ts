import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureVideoTable } from "@/lib/video-guard-server";
export const dynamic = "force-dynamic";
export async function POST(request) {
  try {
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
