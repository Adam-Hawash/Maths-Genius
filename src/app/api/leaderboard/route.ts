// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { syncLedger } from "@/lib/points-ledger";
var CACHE_TTL_MS = 6e4;
var cachedAt = 0;
var cachedRows = null;
export async function GET() {
  try {
    if (cachedRows && Date.now() - cachedAt < CACHE_TTL_MS) {
      return NextResponse.json({ leaderboard: cachedRows });
    }
  } catch (e) {
  }
  try {
    await syncLedger();
    var rows = await db.$queryRawUnsafe(
      "SELECT s.id, s.name, s.grade, s.phone, COALESCE(SUM(pl.points), 0) AS totalPoints FROM PointsLedger pl INNER JOIN Student s ON s.id = pl.studentId WHERE s.status IN ('approved', 'paid') GROUP BY s.id, s.name, s.grade, s.phone HAVING totalPoints > 0 ORDER BY totalPoints DESC, s.name ASC LIMIT 50"
    ) || [];
    /* (و135) الاسم مرة واحدة بس بعدد النقاط — بالحرف بطلب المستر:
       لو نفس الطالب له أكثر من سجل بنفس رقم التليفون، بنجمع نقاطه
       كلها تحت اسم واحد بدل ما يتكرر في الترتيب */
    var normPh = function(v) {
      var t = String(v == null ? "" : v).replace(/[^0-9]/g, "");
      if (t.length === 12 && t.indexOf("20") === 0) t = "0" + t.slice(2);
      else if (t.length > 11) t = t.slice(t.length - 11);
      return t;
    };
    var byPhone = {};
    var merged = [];
    for (var m = 0; m < (rows || []).length; m++) {
      var r0 = rows[m];
      var pk = normPh(r0.phone);
      if (pk && byPhone[pk]) {
        byPhone[pk].totalPoints = (Number(byPhone[pk].totalPoints) || 0) + (Number(r0.totalPoints) || 0);
      } else {
        if (pk) byPhone[pk] = r0;
        merged.push(r0);
      }
    }
    merged.sort(function(a, b) {
      return (Number(b.totalPoints) || 0) - (Number(a.totalPoints) || 0) || String(a.name || "").localeCompare(String(b.name || ""));
    });
    var leaderboard = (merged.slice(0, 3)).map(function(r) {
      var displayName = String(r.name || "طالب").trim().replace(/\s+/g, " ") || "طالب";
      var total = Number(r.totalPoints) || 0;
      var totalClean = Math.round(total * 10) / 10;
      if (totalClean % 1 === 0) totalClean = Math.round(totalClean);
      return {
        name: displayName,
        grade: String(r.grade || ""),
        totalPoints: totalClean
      };
    });
    cachedRows = leaderboard;
    cachedAt = Date.now();
    return NextResponse.json({ leaderboard });
  } catch (error) {
    console.error("Leaderboard error:", error);
    return NextResponse.json({ leaderboard: [] });
  }
}
