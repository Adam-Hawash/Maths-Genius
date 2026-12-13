// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/video-guard-server";
var _tablesReady = false;
async function ensureDailyInfoTables() {
  if (_tablesReady) return;
  var DDL = [
    `CREATE TABLE IF NOT EXISTS DailyInfo (id TEXT PRIMARY KEY, dateKey TEXT NOT NULL DEFAULT "", kind TEXT NOT NULL DEFAULT 'info', title TEXT NOT NULL DEFAULT "", body TEXT NOT NULL DEFAULT "", mediaPath TEXT NOT NULL DEFAULT "", mediaName TEXT NOT NULL DEFAULT "", active INTEGER NOT NULL DEFAULT 1, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
    "CREATE TABLE IF NOT EXISTS DailyInfoView (infoId TEXT NOT NULL, studentId TEXT NOT NULL, seenAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(infoId, studentId))",
    "CREATE INDEX IF NOT EXISTS idx_daily_info_date ON DailyInfo(dateKey)"
  ];
  await Promise.all(DDL.map(function(q, i) {
    return db.$executeRawUnsafe(q).catch(function(e) {
      console.error("[daily-info-batch] DDL fail #" + i, e);
    });
  }));
  _tablesReady = true;
}
function nid() {
  return "di" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
export async function POST(req) {
  try {
    var body = await req.json();
    if (!await isAdmin(String(body.adminId || ""))) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    await ensureDailyInfoTables();
    var items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) return NextResponse.json({ error: "مفيش معلومات للحفظ" }, { status: 400 });
    if (items.length > 60) return NextResponse.json({ error: "الحد الأقصى 60 معلومة في المرة الواحدة" }, { status: 400 });
    var kind = String(body.kind || "info") === "wisdom" ? "wisdom" : "info";
    var created = 0;
    var skipped = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var dk = /^\d{4}-\d{2}-\d{2}$/.test(String(it.dateKey || "")) ? String(it.dateKey) : "";
      var title = String(it.title || "").trim().slice(0, 200);
      var text = String(it.body || "").trim().slice(0, 4e3);
      if (!dk || !text && !title) {
        skipped++;
        continue;
      }
      try {
        await db.$executeRawUnsafe(
          "INSERT INTO DailyInfo (id, dateKey, kind, title, body, mediaPath, mediaName, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          nid(),
          dk,
          kind,
          title,
          text,
          "",
          "",
          1
        );
        created++;
      } catch (e) {
        skipped++;
        console.error("[daily-info-batch] insert fail #" + i, e);
      }
    }
    if (!created) return NextResponse.json({ error: "مفيش معلومات صالحة للحفظ — راجع النص والتواريخ" }, { status: 400 });
    return NextResponse.json({ ok: true, created, skipped });
  } catch (error) {
    console.error("daily-info batch POST error:", error);
    return NextResponse.json({ error: "خطأ في حفظ الدفعة" }, { status: 500 });
  }
}
