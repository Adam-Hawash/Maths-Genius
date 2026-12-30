// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
import { cairoToday, repairGlitchRows } from "@/lib/xp-streak";
import { startNewChallengeNow, ensureChallenge, XP_CHALLENGE_TOTAL_DAYS, XP_CHALLENGE2_TOTAL_DAYS, XP_CHALLENGE_PRIZE_TEXT } from "@/lib/xp-challenge";
import { awardXp, syncStudentXpBalance } from "@/lib/gamify";
import { listAllBets, cancelBet, settleBetOnSubmit } from "@/lib/homework-bets";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

/* ============================================================
   (و135) أداة الأدمن — تحدي الإكس بي والمراهنات.
   بالحرف بطلب المستر: «حتى لو هعرف أظبطها من صفحة الأدمن، اعمل لي
   حاجة عشان أعرف أرجّعها وأظبطها من غير ما أقول لك».

   GET  = قايمة سلاسل الطلاب + بحث + رهانات + محاولات النهارده
   POST = تحكم كامل: تعديل السلسلة / رجوع لأفضل سلسلة / زيادة يوم /
          إعادة من الأول / ترميم الطلاب اللي اتضربوا بعطل امبارح /
          إلغاء رهان واسترداد نقاطه / حذف محاولة من لوحة الترتيب
   كل حاجة محمية بجلسة الأدمن الموقعة.
   ============================================================ */

async function ensureXpTableAdmin() {
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS XpStreak (studentId TEXT PRIMARY KEY, streak INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0, lastDay TEXT NOT NULL DEFAULT '', updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    );
  } catch (e) {
  }
  /* (و158) جدول تقدم التحدي + عمود التحدي (الأول/التاني) — ضمان إن أداة
     الأدمن تشتغل حتى لو محرك الطالب لسه ما اشتغلش على النسخة الجديدة */
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS XpChallengeProgress (studentId TEXT PRIMARY KEY, pos INTEGER NOT NULL DEFAULT 1, lastSolvedDay TEXT NOT NULL DEFAULT '', updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    );
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe("ALTER TABLE XpChallengeProgress ADD COLUMN lastAwarded INTEGER NOT NULL DEFAULT 0");
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe("ALTER TABLE XpChallengeProgress ADD COLUMN lastAwardedDay TEXT NOT NULL DEFAULT ''");
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe("ALTER TABLE XpChallengeProgress ADD COLUMN phase INTEGER NOT NULL DEFAULT 1");
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS XpChallengeAnswer (id TEXT PRIMARY KEY, studentId TEXT NOT NULL DEFAULT '', day INTEGER NOT NULL DEFAULT 0, choice INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe("ALTER TABLE XpChallengeAnswer ADD COLUMN dayKey TEXT NOT NULL DEFAULT ''");
  } catch (e) {
  }
}

/* تاريخ القاهرة لصف SQLite المخزن UTC — createdAt 'YYYY-MM-DD HH:MM:SS' */
function cairoDayOfStored(stored) {
  try {
    var t = String(stored || "").replace(" ", "T") + "Z";
    var ms = new Date(t).getTime() + 2 * 36e5;
    return new Date(ms).toISOString().slice(0, 10);
  } catch (e) {
    return "";
  }
}

export async function GET(request) {
  try {
    var adm = await verifyAdminRequest();
    if (!adm) return NextResponse.json({ ok: false, error: "غير مسموح" }, { status: 401 });
    var blocked = rateLimitRequest(request, { key: "xpadmin:get:" + clientIp(request), limit: 60, message: "طلبات كتير" });
    if (blocked) return blocked;
    /* (و137) الإقلاع الآلي للتحدي الجديد — حتى لو أول زائر للأداة هو الأدمن */
    try {
      await ensureChallenge();
    } catch (eBoot) {
    }
    await ensureXpTableAdmin();
    var url = new URL(request.url);
    var q = String(url.searchParams.get("q") || "").trim();
    var today = cairoToday(0);

    var xpRows = await db.$queryRawUnsafe(
      "SELECT x.studentId, x.streak, x.best, x.lastDay, x.updatedAt, s.name, s.phone, s.grade FROM XpStreak x LEFT JOIN Student s ON s.id = x.studentId ORDER BY x.best DESC, x.streak DESC LIMIT 300"
    );
    var xp = (xpRows || []).map(function(r) {
      return {
        studentId: String(r.studentId || ""),
        name: String(r.name || "طالب"),
        phone: String(r.phone || ""),
        grade: String(r.grade || ""),
        streak: Number(r.streak) || 0,
        best: Number(r.best) || 0,
        lastDay: String(r.lastDay || ""),
        solvedToday: String(r.lastDay || "") === today
      };
    });

    var searchOut = [];
    if (q) {
      var like = "%" + q + "%";
      var sRows = await db.$queryRawUnsafe(
        "SELECT id, name, phone, grade, status FROM Student WHERE (name LIKE ? OR phone LIKE ?) ORDER BY name ASC LIMIT 30",
        like, like
      );
      var mapXp = {};
      for (var i = 0; i < xp.length; i++) mapXp[xp[i].studentId] = xp[i];
      searchOut = (sRows || []).map(function(s) {
        var x = mapXp[String(s.id)] || null;
        return {
          studentId: String(s.id),
          name: String(s.name || "طالب"),
          phone: String(s.phone || ""),
          grade: String(s.grade || ""),
          status: String(s.status || ""),
          streak: x ? x.streak : 0,
          best: x ? x.best : 0,
          lastDay: x ? x.lastDay : "",
          solvedToday: x ? x.solvedToday : false,
          hasRow: !!x
        };
      });
    }

    var bets = await listAllBets(120);

    /* محاولات النهارده (ساحة + فلاش كاردز) — عشان الأدمن يلغي أي نقاط
       اتاخدت تاني بسبب العطل، بالحرف بطلب المستر «تلغي لي النقاط بتاعته» */
    var attempts = [];
    var flashs = [];
    try {
      var aRows = await db.$queryRawUnsafe("SELECT id, studentId, name, score, correctCount, totalQuestions, createdAt FROM ChallengeAttempt ORDER BY createdAt DESC LIMIT 200");
      attempts = (aRows || []).filter(function(r) {
        return cairoDayOfStored(r.createdAt) === today;
      }).map(function(r) {
        return { id: String(r.id), studentId: String(r.studentId || ""), name: String(r.name || ""), score: Number(r.score) || 0, correctCount: Number(r.correctCount) || 0, createdAt: String(r.createdAt || "") };
      });
      var fRows = await db.$queryRawUnsafe("SELECT id, studentId, name, score, correctCount, totalCards, createdAt FROM FlashcardScore ORDER BY createdAt DESC LIMIT 200");
      flashs = (fRows || []).filter(function(r) {
        return cairoDayOfStored(r.createdAt) === today;
      }).map(function(r) {
        return { id: String(r.id), studentId: String(r.studentId || ""), name: String(r.name || ""), score: Number(r.score) || 0, correctCount: Number(r.correctCount) || 0, createdAt: String(r.createdAt || "") };
      });
    } catch (eB) {
    }

    /* (و137) بيانات التحدي الحالي — الجيل ويوم البداية */
    var challengeMeta = { totalDays: XP_CHALLENGE_TOTAL_DAYS, prize: XP_CHALLENGE_PRIZE_TEXT, generation: "", startDay: "", dayNow: 0, daysLeft: 0, participantsCount: 0 };
    try {
      var cfgRows = await db.$queryRawUnsafe("SELECT key, value FROM SiteConfig WHERE key IN ('xp_challenge_generation', 'xp_challenge_start_day')");
      for (var ci = 0; ci < (cfgRows || []).length; ci++) {
        if (String(cfgRows[ci].key) === "xp_challenge_generation") challengeMeta.generation = String(cfgRows[ci].value || "");
        if (String(cfgRows[ci].key) === "xp_challenge_start_day") challengeMeta.startDay = String(cfgRows[ci].value || "");
      }
      /* (و157) اليوم الفعلي في التحدي + المتبقي — بالحرف بطلب المستر:
         «عايز اعرف التحدي اللي انا فيه ده احنا في اليوم الكام فعليا وفاضل له كام يوم» */
      if (challengeMeta.startDay) {
        var diffMs2 = new Date(today + "T00:00:00Z").getTime() - new Date(challengeMeta.startDay + "T00:00:00Z").getTime();
        var diffDays2 = Math.floor(diffMs2 / 86400000);
        challengeMeta.dayNow = Math.max(1, Math.min(XP_CHALLENGE_TOTAL_DAYS, diffDays2 + 1));
        challengeMeta.daysLeft = Math.max(0, XP_CHALLENGE_TOTAL_DAYS - challengeMeta.dayNow);
      }
    } catch (eM) {
    }

    /* (و157) المشاركون في تحدي XP اليومي — كل طالب + موقعه + نقاطه + فلترة الصف */
    var gradeParam = String(url.searchParams.get("grade") || "").trim();
    var participants = [];
    try {
      /* (و158) كل الطلاب — مش بس المشاركين — بالحرف بطلب المستر:
         «في عيال كتير مش عارف، انت مش حاططهم لي كلهم في صفحة الادمن، مظبطها» —
         الطلاب كلهم من جدول الطلاب، واللي شارك معاه موقعه والتحدي اللي فيه
         (الأول 15 يوم / التاني والأخير 20 يوم)، واللي ما شاركش بيبان كمان */
      var pSql = "SELECT s.id AS studentId, s.name, s.phone, s.grade, p.pos, p.phase, p.lastSolvedDay, g.xp AS xpBalance FROM Student s LEFT JOIN XpChallengeProgress p ON p.studentId = s.id LEFT JOIN GamifyProfile g ON g.studentId = s.id" + (gradeParam ? " WHERE s.grade = ?" : "") + " ORDER BY (p.pos IS NULL) ASC, p.pos DESC, s.name ASC LIMIT 1000";
      var pRows = await db.$queryRawUnsafe(pSql, ...(gradeParam ? [gradeParam] : []));
      var chMap = {};
      try {
        var cSum = await db.$queryRawUnsafe("SELECT studentId, COALESCE(SUM(amount),0) AS pts FROM XpLedger WHERE source IN ('xp_challenge','xp_challenge_bonus') GROUP BY studentId");
        for (var smi = 0; smi < (cSum || []).length; smi++) chMap[String(cSum[smi].studentId)] = Math.round(Number(cSum[smi].pts) || 0);
      } catch (eS2) { }
      participants = (pRows || []).map(function(r) {
        var hasProgress = r.pos !== null && r.pos !== undefined;
        return {
          studentId: String(r.studentId || ""),
          name: String(r.name || "طالب"),
          phone: String(r.phone || ""),
          grade: String(r.grade || ""),
          /* (و158) pos=0 معناها الطالب ما شاركش في التحدي لسه */
          pos: hasProgress ? Math.max(1, Number(r.pos) || 1) : 0,
          phase: hasProgress ? (Math.max(1, Number(r.phase) || 1) === 2 ? 2 : 1) : 1,
          lastSolvedDay: String(r.lastSolvedDay || ""),
          challengePoints: chMap[String(r.studentId)] || 0,
          xpBalance: Math.round(Number(r.xpBalance) || 0),
          solvedToday: hasProgress && String(r.lastSolvedDay || "") === today
        };
      });
      /* (و158) المشاركون الفعليين + إجمالي الطلاب + اللي في التحدي التاني */
      challengeMeta.participantsCount = participants.filter(function(r) { return r.pos > 0; }).length;
      challengeMeta.allStudentsCount = participants.length;
      challengeMeta.challenge2Count = participants.filter(function(r) { return r.phase === 2 && r.pos > 0; }).length;
      challengeMeta.challenge2Days = XP_CHALLENGE2_TOTAL_DAYS;
      /* (و160) تقدّم التحدي التاني والأخير — أعلى يوم واصل له طالب + اللي خلصوا 20/20
         بالحرف بطلب المستر: «انا اعرف التحدي ده اليوم كام من ساعه ما نزل؟» */
      var c2Rows = participants.filter(function(r) { return r.phase === 2 && r.pos > 0; });
      var topC2 = null;
      for (var c2i = 0; c2i < c2Rows.length; c2i++) {
        if (!topC2 || c2Rows[c2i].pos > topC2.pos) topC2 = c2Rows[c2i];
      }
      challengeMeta.challenge2MaxPos = topC2 ? Math.min(XP_CHALLENGE2_TOTAL_DAYS, Number(topC2.pos) || 1) : 0;
      challengeMeta.challenge2TopName = topC2 ? String(topC2.name || "") : "";
      challengeMeta.challenge2Done = c2Rows.filter(function(r) { return r.pos > XP_CHALLENGE2_TOTAL_DAYS; }).length;
    } catch (ePart) {
    }
    var gradesList = [];
    try {
      var gRows = await db.$queryRawUnsafe("SELECT DISTINCT grade FROM Student WHERE grade IS NOT NULL AND grade != '' ORDER BY grade LIMIT 30") || [];
      gradesList = gRows.map(function(r) {
        return String(r.grade || "");
      });
    } catch (eG) {
    }

    return NextResponse.json({ ok: true, today, xp, search: searchOut, bets, attempts, flashcards: flashs, challenge: challengeMeta, participants, grades: gradesList }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[xp-admin GET] failed:", String(e && e.message || e));
    return NextResponse.json({ ok: false, error: "مشكلة في تحميل الأداة" }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    var adm = await verifyAdminRequest();
    if (!adm) return NextResponse.json({ ok: false, error: "غير مسموح" }, { status: 401 });
    var blocked = rateLimitRequest(request, { key: "xpadmin:post:" + clientIp(request), limit: 60, message: "طلبات كتير" });
    if (blocked) return blocked;
    await ensureXpTableAdmin();
    var body = {};
    try {
      body = await request.json();
    } catch (e0) {
    }
    var action = String(body.action || "");
    var sid = String(body.studentId || "").trim();

    if (action === "xp_set") {
      /* تعديل سلسلة الطالب يدويًا — الصفر يعني مسح السلسلة خالص (يبدأ من الأول) */
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      var v = Math.max(0, Math.min(Math.round(Number(body.streak) || 0), 365));
      if (v === 0) {
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM XpStreak WHERE studentId = ?", sid);
        });
        return NextResponse.json({ ok: true, deleted: true });
      }
      var cur = await db.$queryRawUnsafe("SELECT best, lastDay FROM XpStreak WHERE studentId = ? LIMIT 1", sid);
      var prevBest = cur && cur.length ? Math.max(0, Number(cur[0].best) || 0) : 0;
      var lastDay = String(body.lastDay || (cur && cur.length ? cur[0].lastDay : "") || "");
      if (String(body.lastDay || "") === "today") lastDay = cairoToday(0);
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT OR REPLACE INTO XpStreak (studentId, streak, best, lastDay, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)",
          sid, v, Math.max(prevBest, v), lastDay
        );
      });
      return NextResponse.json({ ok: true, streak: v, best: Math.max(prevBest, v), lastDay });
    }

    if (action === "xp_restore_best") {
      /* رجّع الطالب لأفضل سلسلة له — ده اللي بيصلح الضحايا اللي عادوا من الأول */
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      var cur2 = await db.$queryRawUnsafe("SELECT best, lastDay FROM XpStreak WHERE studentId = ? LIMIT 1", sid);
      if (!cur2 || cur2.length === 0) return NextResponse.json({ ok: false, error: "الطالب ده مالوش سلسلة أصلًا" }, { status: 404 });
      var best2 = Math.max(1, Number(cur2[0].best) || 1);
      var ld2 = String(body.lastDay || cur2[0].lastDay || "");
      if (String(body.lastDay || "") === "today") ld2 = cairoToday(0);
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE XpStreak SET streak = ?, best = ?, lastDay = ?, updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?", best2, best2, ld2, sid);
      });
      return NextResponse.json({ ok: true, streak: best2, best: best2, lastDay: ld2 });
    }

    if (action === "xp_add_day") {
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      var cur3 = await db.$queryRawUnsafe("SELECT streak, best, lastDay FROM XpStreak WHERE studentId = ? LIMIT 1", sid);
      if (!cur3 || cur3.length === 0) {
        await safeWrite(function() {
          return db.$executeRawUnsafe("INSERT OR REPLACE INTO XpStreak (studentId, streak, best, lastDay, updatedAt) VALUES (?, 1, 1, '', CURRENT_TIMESTAMP)", sid);
        });
        return NextResponse.json({ ok: true, streak: 1, best: 1 });
      }
      var st3 = Math.max(0, Number(cur3[0].streak) || 0) + 1;
      var b3 = Math.max(st3, Number(cur3[0].best) || 0);
      var ld3 = String(body.lastDay || cur3[0].lastDay || "");
      if (String(body.lastDay || "") === "today") ld3 = cairoToday(0);
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE XpStreak SET streak = ?, best = ?, lastDay = ?, updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?", st3, b3, ld3, sid);
      });
      return NextResponse.json({ ok: true, streak: st3, best: b3, lastDay: ld3 });
    }

    if (action === "xp_reset") {
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      await safeWrite(function() {
        return db.$executeRawUnsafe("DELETE FROM XpStreak WHERE studentId = ?", sid);
      });
      return NextResponse.json({ ok: true, deleted: true });
    }

    if (action === "repair_now") {
      /* ترميم كل الطلاب اللي اتضربوا بعطل امبارح — متاح في أي وقت للأدمن */
      var fixed = await repairGlitchRows();
      return NextResponse.json({ ok: true, fixed });
    }

    if (action === "new_challenge") {
      /* (و137) بالحرف بطلب المستر: «تعيد خالص يعني تلغي التحدي اللي
         كان موجود النهارده وتبدا في تحدي جديد من يوم واحد» —
         زرار واحد بيلغي التحدي الشغّال وبيمسح كل السلاسل ولوحات
         الترتيب القديمة وبيبدأ التحدي الجديد من يوم 1 وبيبعت
         إشعار لكل الموبايلات (طلاب + أولياء أمور) */
      var boot = await startNewChallengeNow();
      return NextResponse.json({ ok: true, boot });
    }

    /* (و157) زوّد/خصم يوم للطالب في التحدي — «هو في يوم ما حضرهوش
       فانا ممكن اعديه له عادي ازود له يوم» — بتزحزح pos ±1 */
    if (action === "challenge_day_shift") {
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      var shift = Math.round(Number(body.shift) || 0);
      if (!shift) return NextResponse.json({ ok: false, error: "حدد الاتجاه" }, { status: 400 });
      try {
        await ensureChallenge();
      } catch (eCh) { }
      var rShift = await db.$queryRawUnsafe("SELECT pos, lastSolvedDay, phase FROM XpChallengeProgress WHERE studentId = ? LIMIT 1", sid);
      var yesterday = cairoToday(-1);
      if (!rShift || !rShift.length) {
        /* (و158) الطالب اللي ما شاركش — أول زوّد يوم بيعمل له صف في التحدي الأول */
        await safeWrite(function() {
          return db.$executeRawUnsafe("INSERT OR REPLACE INTO XpChallengeProgress (studentId, pos, lastSolvedDay, phase, updatedAt) VALUES (?, ?, '', 1, CURRENT_TIMESTAMP)", sid, shift > 0 ? Math.min(2, XP_CHALLENGE_TOTAL_DAYS) : 1);
        });
        return NextResponse.json({ ok: true, pos: shift > 0 ? Math.min(2, XP_CHALLENGE_TOTAL_DAYS) : 1 });
      }
      /* (و158) الزحزحة واعية بالتحدي: الأول سقفه 15 — التاني والأخير سقفه 20 */
      var shiftPhase = Math.max(1, Number(rShift[0].phase) || 1) === 2 ? 2 : 1;
      var shiftTotal = shiftPhase === 2 ? XP_CHALLENGE2_TOTAL_DAYS : XP_CHALLENGE_TOTAL_DAYS;
      var curPos = Math.max(1, Number(rShift[0].pos) || 1);
      if (curPos > shiftTotal) {
        /* الطالب اللي خلص تحديه — الزوّد/الخصم ما يلمسوش؛ الانتقال للتحدي التاني بيجي من عند الطالب نفسه */
        return NextResponse.json({ ok: true, pos: curPos, completed: true });
      }
      var newPos = Math.min(shiftTotal, Math.max(1, curPos + shift));
      if (shift > 0) {
        await safeWrite(function() {
          return db.$executeRawUnsafe("UPDATE XpChallengeProgress SET pos = ?, lastSolvedDay = ?, updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?", newPos, yesterday, sid);
        });
      } else {
        await safeWrite(function() {
          return db.$executeRawUnsafe("UPDATE XpChallengeProgress SET pos = ?, lastSolvedDay = '', updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?", newPos, sid);
        });
      }
      return NextResponse.json({ ok: true, pos: newPos });
    }

    /* (و157) إعادة التحدي للطالب ده من الأول — مسح تقدمه في تحدي XP
       اليومي بس (الرصيد القديم مش بيتلمس) */
    if (action === "reset_student_challenge") {
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      await safeWrite(function() {
        return db.$executeRawUnsafe("DELETE FROM XpChallengeProgress WHERE studentId = ?", sid);
      });
      await safeWrite(function() {
        return db.$executeRawUnsafe("DELETE FROM XpChallengeAnswer WHERE studentId = ?", sid);
      });
      return NextResponse.json({ ok: true, reset: true });
    }

    /* (و157) تعديل رصيد النقاط — زيادة أو خصم (قيمة سالبة للخصم) */
    if (action === "points_adjust") {
      if (!sid) return NextResponse.json({ ok: false, error: "محددش الطالب" }, { status: 400 });
      var amt = Math.max(-10000, Math.min(Math.round(Number(body.amount) || 0), 10000));
      if (amt === 0) return NextResponse.json({ ok: false, error: "اكتب قيمة غير صفر" }, { status: 400 });
      var note = String(body.note || "").slice(0, 120) || (amt > 0 ? "إضافة نقاط (أدمن)" : "خصم نقاط (أدمن)");
      await awardXp(sid, "admin_adjust", amt, note);
      var bal = amt;
      try {
        bal = await syncStudentXpBalance(sid);
      } catch (eBal) {
      }
      return NextResponse.json({ ok: true, amount: amt, balance: bal });
    }

    if (action === "bet_cancel") {
      var bid = String(body.betId || "").trim();
      if (!bid) return NextResponse.json({ ok: false, error: "محددش الرهان" }, { status: 400 });
      var rows = await db.$queryRawUnsafe("SELECT studentId, status FROM HomeworkBet WHERE id = ? LIMIT 1", bid);
      if (!rows || rows.length === 0) return NextResponse.json({ ok: false, error: "الرهان مش موجود" }, { status: 404 });
      var c = await cancelBet(String(rows[0].studentId), bid);
      if (!c.ok) return NextResponse.json({ ok: false, error: c.error }, { status: 409 });
      return NextResponse.json({ ok: true, refund: c.refund });
    }

    if (action === "bet_settle_win") {
      /* الأدمن يرغم تسوية رهان ككسبانة لو حكم إن الطالب استاهل */
      var bid2 = String(body.betId || "").trim();
      if (!bid2) return NextResponse.json({ ok: false, error: "محددش الرهان" }, { status: 400 });
      var rows2 = await db.$queryRawUnsafe("SELECT studentId, homeworkId, stake FROM HomeworkBet WHERE id = ? LIMIT 1", bid2);
      if (!rows2 || rows2.length === 0) return NextResponse.json({ ok: false, error: "الرهان مش موجود" }, { status: 404 });
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE HomeworkBet SET status = 'won', settledAt = CURRENT_TIMESTAMP WHERE id = ?", bid2);
      });
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT OR REPLACE INTO PointsLedger (resultId, studentId, kind, points, note, updatedAt) VALUES (?, ?, 'bet', ?, 'كسبانة رهان (قرار أدمن)', CURRENT_TIMESTAMP)",
          "betwin_" + bid2, String(rows2[0].studentId), (Number(rows2[0].stake) || 0) * 2
        );
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "board_delete") {
      /* إلغاء نقاط اتاخدت تاني بسبب العطل — حذف محاولة من لوحة الترتيب */
      var kind = String(body.kind || "");
      var rid = String(body.id || "").trim();
      if (!rid) return NextResponse.json({ ok: false, error: "محددش السجل" }, { status: 400 });
      if (kind === "attempt") {
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM ChallengeAttempt WHERE id = ?", rid);
        });
        return NextResponse.json({ ok: true });
      }
      if (kind === "flashcard") {
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM FlashcardScore WHERE id = ?", rid);
        });
        return NextResponse.json({ ok: true });
      }
      return NextResponse.json({ ok: false, error: "نوع غير معروف" }, { status: 400 });
    }

    return NextResponse.json({ ok: false, error: "أكشن غير معروف" }, { status: 400 });
  } catch (e) {
    console.error("[xp-admin POST] failed:", String(e && e.message || e));
    return NextResponse.json({ ok: false, error: "مشكلة في تنفيذ الطلب" }, { status: 500 });
  }
}
