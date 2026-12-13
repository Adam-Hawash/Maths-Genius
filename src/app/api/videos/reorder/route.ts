import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { isAdmin, ensureVideoTable } from "@/lib/video-guard-server";
export const dynamic = "force-dynamic";
export async function POST(request) {
  try {
    const body = await request.json();
    const { adminId, orders, mode, units } = body;
    if (!await isAdmin(adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    if (mode === "lessons") {
      if (!Array.isArray(units) || units.length === 0) {
        return NextResponse.json({ error: "لازم تبعت ترتيب الدروس" }, { status: 400 });
      }
      await ensureVideoTable();
      const writes = [];
      for (let i = 0; i < units.length; i++) {
        const ids2 = (Array.isArray(units[i]) ? units[i] : []).map((x) => String(x || "")).filter(Boolean);
        if (!ids2.length) continue;
        writes.push(db.video.updateMany({ where: { id: { in: ids2 } }, data: { sortIndex: i + 1 } }));
      }
      if (!writes.length) return NextResponse.json({ error: "مفيش فيديوهات في الترتيب" }, { status: 400 });
      await safeWrite(async function() {
        await db.$transaction(writes);
        return true;
      });
      return NextResponse.json({ success: true });
    }
    if (!Array.isArray(orders) || orders.length === 0) {
      return NextResponse.json({ error: "لازم تبعت الترتيب الجديد" }, { status: 400 });
    }
    const ids = orders.map((o) => String(o.id || ""));
    const rows = await db.video.findMany({
      where: { id: { in: ids } },
      select: { id: true, groupKey: true }
    });
    const keys = new Set(rows.map((r) => r.groupKey));
    if (keys.size > 1) {
      return NextResponse.json({ error: "الفيديوهات دي مش أجزاء نفس الدرس" }, { status: 400 });
    }
    await safeWrite(async function() {
      const updates = orders.map(
        (o) => db.video.update({ where: { id: String(o.id) }, data: { orderIndex: Math.max(0, Number(o.orderIndex) || 0) } })
      );
      await db.$transaction(updates);
      return true;
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "فشل حفظ الترتيب: " + String(error && error.message || error).slice(0, 160) }, { status: 500 });
  }
}
