// @ts-nocheck
/* ============================================================
   (و156) نواة الـ XP — منقولة من منصة مستر شريف بالحرف بطلب المستر:
   «في منصة مستر وائل عاوز الـ XP زي بتاع مستر شريف بالظبط».

   دفتر النقاط XpLedger (مصدر كل نقطة) + ملف الطالب GamifyProfile
   (الرصيد السريع) — رصيد الطالب بيتزامن من الدفتر فورًا بعد أي حل،
   ونقاط تحدي الـ XP بتتسجّل هنا على طول (أول محاولة صح = +20،
   تاني محاولة صح = +10) زي منصة مستر شريف بالظبط.
   ============================================================ */
import { db } from "@/lib/db";

var _tablesReady = false;

function id() {
  return "xp_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export async function ensureGamifyTables() {
  if (_tablesReady) return;
  var DDL = [
    // ملف الطالب — الرصيد السريع + السلسلة
    'CREATE TABLE IF NOT EXISTS GamifyProfile (studentId TEXT PRIMARY KEY, grade TEXT NOT NULL DEFAULT "", xp REAL NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, bestStreak INTEGER NOT NULL DEFAULT 0, lastActiveDate TEXT NOT NULL DEFAULT "", epoch INTEGER NOT NULL DEFAULT 0, shield INTEGER NOT NULL DEFAULT 0, cosmetics TEXT NOT NULL DEFAULT "[]", openedBoxAt DATETIME, lastNagDate TEXT NOT NULL DEFAULT "", lastParentNagDate TEXT NOT NULL DEFAULT "", createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    // دفتر XP — مصدر كل نقطة (تحدي XP / تعديل أدمن / مكافأة إكمال)
    'CREATE TABLE IF NOT EXISTS XpLedger (id TEXT PRIMARY KEY, studentId TEXT NOT NULL, source TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT "", createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    "CREATE INDEX IF NOT EXISTS idx_xp_ledger_student ON XpLedger(studentId, createdAt)"
  ];
  for (var i = 0; i < DDL.length; i++) {
    try {
      await db.$executeRawUnsafe(DDL[i]);
    } catch (e) {
    }
  }
  _tablesReady = true;
}

/* شفاء شكل جدول الدفتر لو انكسر من نسخة قديمة */
export async function ensureXpLedgerShape(force) {
  try {
    var cols = await db.$queryRawUnsafe("PRAGMA table_info(XpLedger)");
    var names = (cols || []).map(function(c) {
      return String(c.name || "");
    });
    var need = ["id", "studentId", "source", "amount", "note", "createdAt"];
    var missing = need.filter(function(n) {
      return names.indexOf(n) === -1;
    });
    if (!missing.length && !force) return;
    console.warn("[gamify] XpLedger shape mismatch — rebuilding (cols: " + names.join(",") + ")");
    try {
      await db.$executeRawUnsafe("DROP TABLE XpLedger");
    } catch (eD) { }
    await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS XpLedger (id TEXT PRIMARY KEY, studentId TEXT NOT NULL, source TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT "", createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_xp_ledger_student ON XpLedger(studentId, createdAt)");
  } catch (e) {
    console.error("[gamify] XpLedger shape check fail:", e);
  }
}

async function getOrCreateProfile(studentId, grade) {
  try {
    var rows = await db.$queryRawUnsafe("SELECT * FROM GamifyProfile WHERE studentId = ?", studentId);
    if (rows && rows.length) return rows[0];
  } catch (e) {
  }
  try {
    await db.$executeRawUnsafe(
      "INSERT INTO GamifyProfile (studentId, grade) VALUES (?, ?)",
      studentId,
      String(grade || "")
    );
  } catch (e) {
  }
  var created = await db.$queryRawUnsafe("SELECT * FROM GamifyProfile WHERE studentId = ?", studentId);
  return created && created[0];
}

/* رصيد الطالب — بيتزامن دايمًا من مجموع الدفتر (مصدر الحقيقة) */
export async function syncStudentXpBalance(studentId) {
  await ensureGamifyTables();
  var ledgerSum = 0;
  try {
    var led = await db.$queryRawUnsafe(
      "SELECT COALESCE(SUM(amount), 0) AS s FROM XpLedger WHERE studentId = ?",
      studentId
    ) || [];
    ledgerSum = Math.round(Number(led[0] && led[0].s) || 0);
  } catch (e) {
    ledgerSum = -1;
  }
  if (ledgerSum < 0) {
    try {
      var p0 = await db.$queryRawUnsafe("SELECT xp FROM GamifyProfile WHERE studentId = ? LIMIT 1", studentId) || [];
      return Math.round(Number(p0[0] && p0[0].xp) || 0);
    } catch (e2) {
      return 0;
    }
  }
  try {
    var p = await db.$queryRawUnsafe("SELECT xp FROM GamifyProfile WHERE studentId = ? LIMIT 1", studentId) || [];
    var cached = Math.round(Number(p[0] && p[0].xp) || 0);
    if (cached !== ledgerSum) {
      await getOrCreateProfile(studentId);
      await db.$executeRawUnsafe(
        "UPDATE GamifyProfile SET xp = ?, updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?",
        ledgerSum,
        studentId
      );
      console.log("[gamify] XP balance repaired for " + studentId + ": cached " + cached + " → ledger " + ledgerSum);
    }
  } catch (e) {
  }
  return ledgerSum;
}

/* تسجيل نقاط — بتنضاف للدفتر + الرصيد بيتزود فورًا */
export async function awardXp(studentId, source, amount, note) {
  await ensureGamifyTables();
  try {
    await db.$executeRawUnsafe(
      "INSERT INTO XpLedger (id, studentId, source, amount, note) VALUES (?, ?, ?, ?, ?)",
      id(),
      studentId,
      source,
      amount,
      String(note || "").slice(0, 200)
    );
  } catch (e) {
    console.error("[gamify] XpLedger insert fail (healing):", e);
    try {
      await ensureXpLedgerShape();
    } catch (eH) {
    }
    try {
      await db.$executeRawUnsafe(
        "INSERT INTO XpLedger (id, studentId, source, amount, note) VALUES (?, ?, ?, ?, ?)",
        id(),
        studentId,
        source,
        amount,
        String(note || "").slice(0, 200)
      );
    } catch (e2) {
    }
  }
  try {
    await getOrCreateProfile(studentId);
    await db.$executeRawUnsafe(
      "UPDATE GamifyProfile SET xp = xp + ?, updatedAt = CURRENT_TIMESTAMP WHERE studentId = ?",
      amount,
      studentId
    );
  } catch (e) {
    console.error("[gamify] GamifyProfile xp update fail (ignored):", e);
  }
}
