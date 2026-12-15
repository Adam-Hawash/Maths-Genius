// @ts-nocheck
/* ============================================================
   (و135) المراهنات على الواجبات — بالحرف بطلب المستر:
   «الطالب يقدر يراهن على واجب لسه ما حلّهوش — يدوس رهان
   وتوقع بـ 20 نقطة مثلا، أول ما يدوس توقع يدخل على الواجب
   ده على طول — وبتكون مربوطة عشان ما يخصمش منه نقاط على الفاضي».

   القواعد:
   1) الرهان على واجب لسه ما اتسلّمش بس (مفيش HomeworkResult).
   2) عند وضع الرهان: خصم الرهان من رصيد النقاط فورًا + الواجهة
      بتفتح الواجب في نفس اللحظة (مربوطة — مفيش خصم على الفاضي).
   3) الطالب يقدر يلغي الرهان ويستر point نقاطه ما دام ما سلّمش.
   4) عند التسليم: لو النتيجة 50% أو أكتر = كسبانة ضعف الرهان
      (يرجعله الرهان + نفسه تاني) — لو أقل = الرهان بيخصم.
   5) رهان واحد لكل واجب لكل طالب.

   الجداول: HomeworkBet (raw SQL — زي XpStreak بالظبط عشان
   تشتغل على كل المنصات من غير أي خطوة نشر إضافية).
   ============================================================ */

import { db, safeWrite } from "@/lib/db";
import { ensureLedgerTable } from "@/lib/points-ledger";

var betTableReady = false;

async function ensureBetTable() {
  if (betTableReady) return;
  await ensureLedgerTable();
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS HomeworkBet (id TEXT PRIMARY KEY, studentId TEXT NOT NULL, homeworkId TEXT NOT NULL, stake REAL NOT NULL DEFAULT 20, status TEXT NOT NULL DEFAULT 'active', score REAL NOT NULL DEFAULT 0, maxScore REAL NOT NULL DEFAULT 100, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, settledAt DATETIME)"
    );
    try {
      await db.$executeRawUnsafe("CREATE UNIQUE INDEX IF NOT EXISTS HomeworkBet_unique_student_hw ON HomeworkBet (studentId, homeworkId)");
    } catch (eIx) {
    }
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS HomeworkBet_student_idx ON HomeworkBet (studentId)");
    } catch (eIx2) {
    }
    betTableReady = true;
  } catch (e) {
    console.error("[homework-bets] ensure table failed:", e);
  }
}

/* رصيد الطالب الحقيقي من سجل النقاط */
export async function availablePoints(studentId) {
  await ensureLedgerTable();
  try {
    var rows = await db.$queryRawUnsafe("SELECT COALESCE(SUM(points), 0) AS total FROM PointsLedger WHERE studentId = ?", String(studentId || ""));
    return Math.round((Number(rows && rows.length ? rows[0].total : 0) || 0) * 10) / 10;
  } catch (e) {
    return 0;
  }
}

function betIdNew() {
  return "bet_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* وضع رهان — كل التحققات سيرفريًا */
export async function placeBet(studentId, homeworkId, stake) {
  var sid = String(studentId || "").trim();
  var hid = String(homeworkId || "").trim();
  var st = Math.round(Number(stake) || 0);
  if (!sid || !hid) return { ok: false, error: "بيانات ناقصة" };
  if (!(st >= 10 && st <= 100)) return { ok: false, error: "الرهان لازم يكون من 10 لـ 100 نقطة" };
  await ensureBetTable();
  try {
    var hw = await db.$queryRawUnsafe("SELECT id, title FROM Homework WHERE id = ? LIMIT 1", hid);
    if (!hw || hw.length === 0) return { ok: false, error: "الواجب مش موجود" };
    var solved = await db.$queryRawUnsafe("SELECT id FROM HomeworkResult WHERE studentId = ? AND homeworkId = ? LIMIT 1", sid, hid);
    if (solved && solved.length > 0) return { ok: false, error: "انت سلّمت الواجب ده قبل كده — مفيش رهان على واجب متسلّم" };
    var existing = await db.$queryRawUnsafe("SELECT id, status FROM HomeworkBet WHERE studentId = ? AND homeworkId = ? LIMIT 1", sid, hid);
    var balance = await availablePoints(sid);
    if (balance < st) return { ok: false, error: "رصيدك " + balance + " نقطة وما يكفيش رهان " + st + " نقطة", balance: balance };
    var bid = "";
    if (existing && existing.length > 0) {
      var ex = existing[0];
      if (String(ex.status || "") === "active") return { ok: false, error: "عندك رهان نشط على الواجب ده بالفعل" };
      if (String(ex.status || "") === "won" || String(ex.status || "") === "lost") return { ok: false, error: "الرهان ده اتحسم قبل كده" };
      /* كان ملغي — نفعّله تاني بنفس الرهان الجديد */
      bid = String(ex.id);
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE HomeworkBet SET stake = ?, status = 'active', score = 0, maxScore = 100, settledAt = NULL WHERE id = ?", st, bid);
      });
    } else {
      bid = betIdNew();
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT INTO HomeworkBet (id, studentId, homeworkId, stake, status, score, maxScore, createdAt) VALUES (?, ?, ?, ?, 'active', 0, 100, CURRENT_TIMESTAMP)",
          bid, sid, hid, st
        );
      });
    }
    /* خصم الرهان من سجل النقاط — مربوط بفتح الواجب في الواجهة فورًا */
    await safeWrite(function() {
      return db.$executeRawUnsafe(
        "INSERT OR REPLACE INTO PointsLedger (resultId, studentId, kind, points, note, updatedAt) VALUES (?, ?, 'bet', ?, 'رهان على واجب', CURRENT_TIMESTAMP)",
        "bet_" + bid, sid, -st
      );
    });
    var newBalance = await availablePoints(sid);
    return { ok: true, betId: bid, stake: st, balance: newBalance, homeworkId: hid };
  } catch (e) {
    console.error("[homework-bets] place failed:", e);
    return { ok: false, error: "مشكلة في وضع الرهان — جرب تاني" };
  }
}

/* إلغاء رهان نشط + استرداد النقاط — مسموح ما دام ما سلّمش */
export async function cancelBet(studentId, betId) {
  var sid = String(studentId || "").trim();
  var bid = String(betId || "").trim();
  if (!sid || !bid) return { ok: false, error: "بيانات ناقصة" };
  await ensureBetTable();
  try {
    var rows = await db.$queryRawUnsafe("SELECT id, stake, status, homeworkId FROM HomeworkBet WHERE id = ? AND studentId = ? LIMIT 1", bid, sid);
    if (!rows || rows.length === 0) return { ok: false, error: "الرهان مش موجود" };
    var b = rows[0];
    if (String(b.status || "") !== "active") return { ok: false, error: "الرهان ده مش نشط أصلاً" };
    var solved = await db.$queryRawUnsafe("SELECT id FROM HomeworkResult WHERE studentId = ? AND homeworkId = ? LIMIT 1", sid, String(b.homeworkId || ""));
    if (solved && solved.length > 0) return { ok: false, error: "انت سلّمت الواجب — الرهان اتحسم بالفعل" };
    var st = Number(b.stake) || 0;
    await safeWrite(function() {
      return db.$executeRawUnsafe("UPDATE HomeworkBet SET status = 'cancelled', settledAt = CURRENT_TIMESTAMP WHERE id = ?", bid);
    });
    await safeWrite(function() {
      return db.$executeRawUnsafe(
        "INSERT OR REPLACE INTO PointsLedger (resultId, studentId, kind, points, note, updatedAt) VALUES (?, ?, 'bet', ?, 'استرداد رهان ملغي', CURRENT_TIMESTAMP)",
        "betref_" + bid, sid, st
      );
    });
    var newBalance = await availablePoints(sid);
    return { ok: true, refund: st, balance: newBalance };
  } catch (e) {
    console.error("[homework-bets] cancel failed:", e);
    return { ok: false, error: "مشكلة في إلغاء الرهان" };
  }
}

/* تسوية الرهان عند تسليم الواجب — بتتنادى من مسار التسليم نفسه.
   ناجح = 50% أو أكتر → كسبانة ضعف الرهان. أقل → الرهان بيخصم.
   مستحيل تكسر التسليم — كل حاجة جوه try/catch. */
export async function settleBetOnSubmit(studentId, homeworkId, score, maxScore) {
  try {
    var sid = String(studentId || "").trim();
    var hid = String(homeworkId || "").trim();
    if (!sid || !hid) return null;
    await ensureBetTable();
    var rows = await db.$queryRawUnsafe("SELECT id, stake, status FROM HomeworkBet WHERE studentId = ? AND homeworkId = ? LIMIT 1", sid, hid);
    if (!rows || rows.length === 0) return null;
    var b = rows[0];
    if (String(b.status || "") !== "active") return null;
    var st = Number(b.stake) || 0;
    var sc = Number(score) || 0;
    var mx = Number(maxScore) || 100;
    var win = mx > 0 && (sc / mx) >= 0.5;
    await safeWrite(function() {
      return db.$executeRawUnsafe("UPDATE HomeworkBet SET status = ?, score = ?, maxScore = ?, settledAt = CURRENT_TIMESTAMP WHERE id = ?", win ? "won" : "lost", sc, mx, String(b.id));
    });
    if (win) {
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT OR REPLACE INTO PointsLedger (resultId, studentId, kind, points, note, updatedAt) VALUES (?, ?, 'bet', ?, 'كسبانة رهان واجب', CURRENT_TIMESTAMP)",
          "betwin_" + String(b.id), sid, st * 2
        );
      });
    }
    return { ok: true, betId: String(b.id), stake: st, win: win, payout: win ? st * 2 : 0 };
  } catch (e) {
    console.error("[homework-bets] settle failed (ignored):", e);
    return null;
  }
}

/* رهانات الطالب — مع عنوان الواجب */
export async function listStudentBets(studentId) {
  await ensureBetTable();
  try {
    var rows = await db.$queryRawUnsafe(
      "SELECT b.id, b.homeworkId, b.stake, b.status, b.score, b.maxScore, b.createdAt, h.title AS homeworkTitle FROM HomeworkBet b LEFT JOIN Homework h ON h.id = b.homeworkId WHERE b.studentId = ? ORDER BY b.createdAt DESC LIMIT 60",
      String(studentId || "")
    );
    return (rows || []).map(function(r) {
      return {
        id: String(r.id),
        homeworkId: String(r.homeworkId || ""),
        homeworkTitle: String(r.homeworkTitle || "واجب"),
        stake: Number(r.stake) || 0,
        status: String(r.status || "active"),
        score: Number(r.score) || 0,
        maxScore: Number(r.maxScore) || 100,
        createdAt: String(r.createdAt || "")
      };
    });
  } catch (e) {
    return [];
  }
}

/* كل الرهانات — للأداة بتاعة الأدمن */
export async function listAllBets(limit) {
  await ensureBetTable();
  try {
    var rows = await db.$queryRawUnsafe(
      "SELECT b.id, b.studentId, b.homeworkId, b.stake, b.status, b.score, b.maxScore, b.createdAt, s.name AS studentName, s.phone AS studentPhone, h.title AS homeworkTitle FROM HomeworkBet b LEFT JOIN Student s ON s.id = b.studentId LEFT JOIN Homework h ON h.id = b.homeworkId ORDER BY b.createdAt DESC LIMIT ?",
      Math.min(Math.max(Number(limit) || 100, 1), 300)
    );
    return (rows || []).map(function(r) {
      return {
        id: String(r.id),
        studentId: String(r.studentId || ""),
        studentName: String(r.studentName || "طالب"),
        studentPhone: String(r.studentPhone || ""),
        homeworkId: String(r.homeworkId || ""),
        homeworkTitle: String(r.homeworkTitle || "واجب"),
        stake: Number(r.stake) || 0,
        status: String(r.status || "active"),
        score: Number(r.score) || 0,
        maxScore: Number(r.maxScore) || 100,
        createdAt: String(r.createdAt || "")
      };
    });
  } catch (e) {
    return [];
  }
}
